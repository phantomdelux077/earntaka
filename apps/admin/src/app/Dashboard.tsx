import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  Activity, Bell, ChevronRight, Megaphone, MessageCircle,
  CircleDollarSign, ClipboardList, CreditCard, Gauge, LayoutDashboard,
  Gift, LogOut, Menu, Search, Settings, ShieldAlert, Users, Wallet,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import CommunityChat from "./CommunityChat";
import CoinAdjustments from "./CoinAdjustments";

type Role = "owner" | "finance_manager" | "support_agent" | "moderator";
type NavItem = { label: string; icon: typeof LayoutDashboard; tab?: string; badge?: string; allowed: Role[] };
const allRoles: Role[] = ["owner", "finance_manager", "support_agent", "moderator"];
const financeRoles: Role[] = ["owner", "finance_manager"];
const supportRoles: Role[] = ["owner", "support_agent"];
const moderationRoles: Role[] = ["owner", "moderator"];
const groups: { title: string; items: NavItem[] }[] = [
  { title: "HOME", items: [{ label: "Dashboard", icon: LayoutDashboard, allowed: allRoles }] },
  { title: "PEOPLE", items: [
    { label: "User directory", icon: Users, tab: "t-users", allowed: [...supportRoles, ...moderationRoles] },
    { label: "Support tickets", icon: Bell, tab: "t-support", allowed: supportRoles },
    { label: "Notifications", icon: Activity, tab: "t-notifications", allowed: supportRoles },
    { label: "Community chat", icon: MessageCircle, allowed: allRoles },
  ]},
  { title: "MONEY", items: [
    { label: "Withdrawal review", icon: Wallet, tab: "t-pending", allowed: financeRoles },
    { label: "Withdrawal history", icon: CreditCard, tab: "t-history", allowed: financeRoles },
    { label: "Fees & limits", icon: Settings, tab: "t-fees", allowed: financeRoles },
    { label: "Finance & funds", icon: CircleDollarSign, tab: "t-finance", allowed: financeRoles },
    { label: "Rewards & bonuses", icon: Gift, tab: "t-rewards", allowed: financeRoles },
  ]},
  { title: "OFFERS", items: [
    { label: "Provider settings", icon: ClipboardList, tab: "t-providers", allowed: financeRoles },
    { label: "Offers & conversions", icon: Gauge, tab: "t-offers", allowed: [...financeRoles, ...moderationRoles] },
  ]},
  { title: "SAFETY", items: [{ label: "Security & audit", icon: ShieldAlert, tab: "t-security", allowed: moderationRoles }] },
  { title: "ADMIN", items: [{ label: "Coin adjustments", icon: CircleDollarSign, allowed: ["owner"] }, { label: "Team & access", icon: Users, tab: "t-team", allowed: ["owner"] }, { label: "Site presentation", icon: Megaphone, allowed: ["owner"] }] },
];
type Overview = {
  error?: string;
  stats?: { total_users?: number; total_completions?: number; total_credited_coins?: number; pending_withdrawals?: number; paid_withdrawals?: number };
  pending_withdrawals?: Array<{ id: string; user_id: string; user_name: string; coins: number; method: string; fee_coins: number; net_coins: number; status: string; created_at: string }>;
  finance?: { provider_accrued_cents?: number; provider_received_cents?: number; pending_revenue_cents?: number; cleared_funds_cents?: number; available_funds_cents?: number; reserved_withdrawal_funds_cents?: number; user_payable_cents?: number; negative_user_balance_coins?: number; users_with_negative_balance?: number; business_revenue_cents?: number; funding_shortfall_cents?: number } | null;
};
const formatUsd = (cents?: number) => "$" + ((Number(cents || 0)) / 100).toFixed(2);

export default function Dashboard({ role, onSignOut }: { role: Role; onSignOut: () => void }) {
  const [active, setActive] = useState("Dashboard");
  const [search, setSearch] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState("");
  const [siteSettings, setSiteSettings] = useState({ announcement_text: "", announcement_color: "#16a34a", announcement_active: false, ticker_speed_ms: 28000, live_activity_enabled: true });
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState("");
  const canSeeFinance = role === "owner" || role === "finance_manager";
  const loadOverview = useCallback(async () => {
    if (!supabase) { setOverviewError("Supabase configuration is missing."); setOverviewLoading(false); return; }
    setOverviewLoading(true); setOverviewError("");
    try {
      const { data, error } = await supabase.functions.invoke<Overview>("earntaka-admin-withdrawals", { body: { action: "dashboard_overview" } });
      if (error) throw error;
      if (!data || data.error) throw new Error(data?.error || "Dashboard data could not be loaded.");
      setOverview(data);
    } catch (error) {
      setOverviewError(error instanceof Error ? error.message : "Dashboard data could not be loaded.");
    } finally { setOverviewLoading(false); }
  }, []);
  useEffect(() => { void loadOverview(); }, [loadOverview]);
  useEffect(() => {
    if (role !== "owner" || active !== "Site presentation" || !supabase) return;
    void supabase.functions.invoke("earntaka-admin-withdrawals", { body: { action: "get_site_settings" } }).then(({ data, error }) => {
      if (error || !data?.settings) { setSettingsMessage("Could not load site presentation settings."); return; }
      setSiteSettings(data.settings);
    });
  }, [role, active]);
  async function saveSiteSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || role !== "owner") return;
    setSettingsBusy(true); setSettingsMessage("");
    try {
      const { data, error } = await supabase.functions.invoke("earntaka-admin-withdrawals", { body: { action: "update_site_settings", ...siteSettings } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setSiteSettings(data.settings);
      setSettingsMessage("Settings saved. The public banner and ticker update on the next page refresh.");
    } catch (error) { setSettingsMessage(error instanceof Error ? error.message : "Settings could not be saved."); }
    finally { setSettingsBusy(false); }
  }
  const visibleGroups = groups.map((group) => ({ ...group, items: group.items.filter((item) => item.allowed.includes(role)) })).filter((group) => group.items.length);
  // The overview search is deliberately scoped to the withdrawal queue shown on this screen.
  const visibleWithdrawals = useMemo(() => (overview?.pending_withdrawals || []).filter((item) =>
    [item.id, item.user_name, item.method, item.status].join(" ").toLowerCase().includes(search.toLowerCase())
  ), [overview, search]);
  const stats = overview?.stats || {};
  const metrics = [
    { label: "Registered users", value: Number(stats.total_users || 0).toLocaleString(), Icon: Users },
    { label: "Offer completions", value: Number(stats.total_completions || 0).toLocaleString(), Icon: Activity },
    { label: "Coins awarded", value: Number(stats.total_credited_coins || 0).toLocaleString(), Icon: CircleDollarSign },
    ...(canSeeFinance ? [
      { label: "Pending withdrawals", value: Number(stats.pending_withdrawals || 0).toLocaleString(), Icon: Wallet },
      { label: "Cleared funds", value: formatUsd(overview?.finance?.cleared_funds_cents), Icon: ClipboardList },
    ] : []),
  ];
  const activeItem = visibleGroups.flatMap((group) => group.items).find((item) => item.label === active);
  const title = active;
  const roleLabel = role === "owner" ? "Owner" : role === "finance_manager" ? "Finance Manager" : role === "support_agent" ? "Support Agent" : "Moderator";

  function choose(label: string) {
    setActive(label);
    setMobileOpen(false);
    setNotice("");
  }

  return <div className="min-h-screen bg-[#04110d] text-slate-100">
    {mobileOpen && <button aria-label="Close navigation overlay" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-30 bg-black/70 lg:hidden" />}
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col border-r border-[#17402f] bg-[#071b14] transition-transform lg:translate-x-0 ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}>
      <div className="flex h-[76px] items-center gap-3 border-b border-[#17402f] px-4">
        <div className="inline-block shrink-0 font-['Outfit',_'Segoe_UI',_Roboto,_Arial,_sans-serif] text-[25px] font-black leading-none tracking-[-1px]">
          <div><span className="text-white">Earn</span><span className="text-transparent [-webkit-text-stroke:1.3px_#22e58a]">Taka</span></div>
          <span className="mt-1.5 block h-[5px] w-[88px] rounded-md bg-gradient-to-r from-[#22e58a] to-transparent" aria-hidden="true" />
        </div>
        <div className="text-[11px] text-slate-500">ADMIN WORKSPACE</div>
        <button aria-label="Close menu" onClick={() => setMobileOpen(false)} className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-slate-800 lg:hidden"><X size={18}/></button>
      </div>
      <nav aria-label="Admin navigation" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {visibleGroups.map((group) => <div key={group.title}>
          <p className="mb-2 px-3 text-[10px] font-bold tracking-[0.18em] text-slate-600">{group.title}</p>
          <div className="space-y-1">{group.items.map((item) => {
            const Icon = item.icon; const selected = active === item.label;
            return <button key={item.label} onClick={() => choose(item.label)} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] transition ${selected ? "bg-emerald-500/15 font-semibold text-green-200 ring-1 ring-emerald-400/20" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-100"}`}>
              <Icon size={17} strokeWidth={1.8}/><span className="flex-1">{item.label}</span>
              {item.badge && <span className={`rounded-md px-1.5 py-0.5 text-[10px] ${item.label === "Fraud & risk" ? "bg-rose-500/15 text-rose-300" : "bg-slate-800 text-slate-400"}`}>{item.label === "Withdrawals" ? "—" : item.badge}</span>}
            </button>;
          })}</div>
        </div>)}
      </nav>
      <div className="border-t border-[#17402f] p-4">
        <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] p-3">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-emerald-500 to-green-400 text-xs font-bold text-slate-950">ET</div>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">EarnTaka Admin</p><p className="truncate text-[10px] text-slate-500">{roleLabel}</p></div>
          <button aria-label="Sign out" title="Sign out" onClick={onSignOut} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-white"><LogOut size={16}/></button>
        </div>
        <p className="mt-3 text-center text-[10px] text-slate-600">Secure admin session · role verified</p>
      </div>
    </aside>

    <div className="min-h-screen lg:pl-[232px]">
      <header className="sticky top-0 z-20 border-b border-[#17402f] bg-[#04110d]/90 backdrop-blur-xl">
        <div className="flex min-h-[76px] flex-wrap items-center gap-3 px-4 py-3 sm:px-7">
          <button aria-label="Open navigation" onClick={() => setMobileOpen(true)} className="rounded-lg border border-slate-800 p-2 text-slate-300 lg:hidden"><Menu size={18}/></button>
          <div className="min-w-[130px] flex-1"><h1 className="text-lg font-bold tracking-tight">{title}</h1><p className="text-[11px] text-slate-500">Manage your EarnTaka platform</p></div>
          {active === "Dashboard" && <div className="relative hidden w-full max-w-[290px] md:block">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"/>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search withdrawal requests…" aria-label="Search withdrawal requests" className="w-full rounded-lg border border-[#1c5039] bg-[#082319] py-2.5 pl-9 pr-3 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-emerald-400"/>
          </div>
          </div>}
          <a href="/admin-legacy.html" className="rounded-lg border border-slate-700 px-3.5 py-2.5 text-xs font-semibold text-slate-300 transition hover:border-green-400/40 hover:text-green-200">Advanced tools</a>
        </div>
      </header>

      {active === "Coin adjustments" && role === "owner" ? (
        <CoinAdjustments/>
      ) : active === "Site presentation" && role === "owner" ? (
        <main className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-7 sm:py-8">
          <section className="rounded-2xl border border-[#17402f] bg-[#082319] p-5 sm:p-6">
            <h2 className="text-base font-semibold">Public announcement & activity ticker</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">These controls change public presentation only. They cannot change wallet balances, provider settings, withdrawals or finance rules.</p>
            <form onSubmit={saveSiteSettings} className="mt-5 space-y-4">
              <label className="block text-xs text-slate-400">Announcement text (max 240 characters)
                <textarea maxLength={240} value={siteSettings.announcement_text} onChange={e => setSiteSettings(v => ({ ...v, announcement_text: e.target.value }))} rows={3} className="mt-2 w-full rounded-xl border border-slate-700 bg-[#04110d] p-3 text-sm text-slate-100" />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-xs text-slate-400">Banner colour
                  <input type="color" value={siteSettings.announcement_color} onChange={e => setSiteSettings(v => ({ ...v, announcement_color: e.target.value }))} className="mt-2 h-11 w-full rounded-lg border border-slate-700 bg-[#04110d] p-1" />
                </label>
                <label className="block text-xs text-slate-400">Ticker speed (milliseconds; higher = slower)
                  <input type="number" min={12000} max={90000} step={1000} value={siteSettings.ticker_speed_ms} onChange={e => setSiteSettings(v => ({ ...v, ticker_speed_ms: Number(e.target.value) }))} className="mt-2 w-full rounded-lg border border-slate-700 bg-[#04110d] p-3 text-sm text-white" />
                </label>
              </div>
              <label className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#071b14] p-3 text-sm text-slate-300">
                <input type="checkbox" checked={siteSettings.announcement_active} onChange={e => setSiteSettings(v => ({ ...v, announcement_active: e.target.checked }))} className="h-4 w-4 accent-green-500" /> Show announcement banner
              </label>
              <label className="flex items-center gap-3 rounded-xl border border-slate-800 bg-[#071b14] p-3 text-sm text-slate-300">
                <input type="checkbox" checked={siteSettings.live_activity_enabled} onChange={e => setSiteSettings(v => ({ ...v, live_activity_enabled: e.target.checked }))} className="h-4 w-4 accent-green-500" /> Show live activity ticker
              </label>
              {settingsMessage && <p role="status" className="rounded-lg border border-slate-700 p-3 text-xs text-slate-300">{settingsMessage}</p>}
              <button disabled={settingsBusy} className="rounded-xl bg-gradient-to-r from-green-400 to-emerald-600 px-5 py-3 text-sm font-bold text-slate-950 disabled:opacity-50">{settingsBusy ? "Saving…" : "Save presentation settings"}</button>
            </form>
          </section>
        </main>
      ) : active === "Community chat" ? (
        <main className="mx-auto max-w-5xl px-4 py-6 sm:px-7 sm:py-8"><CommunityChat/></main>
      ) : active === "Dashboard" ? (
      <main className="mx-auto max-w-[1600px] space-y-6 px-4 py-6 sm:px-7 sm:py-8">
        {notice && <div role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] px-4 py-3 text-xs text-emerald-100">{notice}</div>}
        {overviewError && <div role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] px-4 py-3 text-xs text-rose-200">{overviewError}</div>}
        <section aria-label="Live key performance indicators" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {metrics.map(({ label, value, Icon }) => <article key={label} className="rounded-2xl border border-[#17402f] bg-[#082319] p-4 transition hover:-translate-y-0.5 hover:border-emerald-400/30">
            <div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-400">{label}</span><span className="rounded-lg bg-emerald-400/10 p-2 text-emerald-300"><Icon size={16}/></span></div>
            <strong className="mt-4 block text-[clamp(1.35rem,2vw,1.8rem)] font-bold tracking-tight">{overviewLoading ? "—" : value}</strong>
            <p className="mt-2 text-[10px] text-slate-600">From the secured EarnTaka admin API</p>
          </article>)}
        </section>

        {canSeeFinance && <section className="rounded-2xl border border-[#17402f] bg-[#082319] p-5 sm:p-6">
          <div className="mb-5"><h3 className="text-sm font-semibold">Finance position</h3><p className="mt-1 text-xs text-slate-500">USD ledger figures · pending provider revenue is not cleared cash</p></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Provider receivables", formatUsd(overview?.finance?.pending_revenue_cents)],
              ["Cleared funds", formatUsd(overview?.finance?.cleared_funds_cents)],
              ["Available to approve", formatUsd(overview?.finance?.available_funds_cents)],
              ["Reserved for approved withdrawals", formatUsd(overview?.finance?.reserved_withdrawal_funds_cents)],
              ["User payable", formatUsd(overview?.finance?.user_payable_cents)],
              ["Negative user balances", `${Number(overview?.finance?.negative_user_balance_coins || 0).toLocaleString()} coins`],
              ["Users with negative balances", Number(overview?.finance?.users_with_negative_balance || 0).toLocaleString()],
              ["Funding shortfall", formatUsd(overview?.finance?.funding_shortfall_cents)],
            ].map(([label, value]) => <div key={label} className="rounded-xl border border-slate-800 bg-[#071b14] p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-2 text-xl font-bold text-slate-100">{overviewLoading ? "—" : value}</p></div>)}
          </div>
          <p className="mt-4 text-[10px] text-slate-600">Record only provider payments that have actually cleared. User payouts remain Litecoin-only.</p>
        </section>}

        {canSeeFinance && <section className="overflow-hidden rounded-2xl border border-[#17402f] bg-[#082319]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#17402f] px-5 py-4 sm:px-6"><div><h3 className="text-sm font-semibold">Withdrawal queue</h3><p className="mt-1 text-xs text-slate-500">Pending requests and approved requests with cleared funds reserved · Litecoin (LTC) only</p></div><button onClick={() => choose("Withdrawal review")} className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.04]">Open review queue <ChevronRight size={13} className="ml-1 inline"/></button></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-xs"><thead className="bg-white/[0.02] text-[10px] uppercase tracking-wider text-slate-500"><tr>{["Request","User","Status","Method","Coins","Net coins","Requested"].map((head) => <th key={head} className="px-5 py-3 font-semibold">{head}</th>)}</tr></thead><tbody className="divide-y divide-slate-800/80">
            {visibleWithdrawals.map((item) => <tr key={item.id} className="transition hover:bg-white/[0.02]"><td className="px-5 py-4 font-semibold text-slate-300">{item.id.slice(0,8)}</td><td className="px-5 py-4 text-slate-400">{item.user_name}</td><td className="px-5 py-4 text-xs text-slate-300">{item.status === "approved" ? "Approved · funds reserved" : "Awaiting funds"}</td><td className="px-5 py-4"><span className="rounded-md bg-slate-800 px-2 py-1 text-[10px] font-semibold">LTC</span></td><td className="px-5 py-4 text-slate-300">{Number(item.coins).toLocaleString()}</td><td className="px-5 py-4 text-slate-300">{Number(item.net_coins).toLocaleString()}</td><td className="px-5 py-4 text-slate-400">{new Date(item.created_at).toLocaleString()}</td></tr>)}
          </tbody></table></div>
          {!overviewLoading && visibleWithdrawals.length === 0 && <div className="px-6 py-10 text-center text-xs text-slate-500">{search ? "No pending withdrawals match this search." : "No pending withdrawals."}</div>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#17402f] px-5 py-3 text-[10px] text-slate-600"><span>{visibleWithdrawals.length} pending request(s)</span><span>Final payment is guarded by cleared-funds checks.</span></div>
        </section>}
        {!canSeeFinance && <section className="rounded-2xl border border-[#17402f] bg-[#082319] p-5"><h3 className="text-sm font-semibold">Operations access</h3><p className="mt-2 text-xs leading-5 text-slate-400">Your role can access the member, support, notification or moderation modules shown in the sidebar. Financial controls are restricted to Owner and Finance Manager roles.</p></section>}
        <footer className="pb-4 text-center text-[10px] text-slate-700">EarnTaka Admin · Live figures are returned by the secured administrator API.</footer>
      </main>
      ) : (
        <main className="px-3 py-4 sm:px-6 sm:py-6">
          <section className="overflow-hidden rounded-2xl border border-[#17402f] bg-[#082319]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#17402f] px-4 py-3 sm:px-5">
              <div><p className="text-sm font-semibold">{active}</p><p className="mt-1 text-[11px] text-slate-500">Manage this area using the secure tools below.</p></div>
              <a href="/admin-legacy.html" target="_blank" rel="noreferrer" className="text-xs font-medium text-green-300 hover:text-green-200">Open full page</a>
            </div>
            <iframe key={active} title={active + " operations"} src={"/admin-legacy.html?embedded=1&tab=" + encodeURIComponent(activeItem?.tab || "t-overview")} className="block h-[calc(100vh-190px)] min-h-[680px] w-full bg-white" />
          </section>
        </main>
      )}
    </div>
  </div>;
}
