import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  Activity, Bell, ChevronRight, Megaphone, MessageCircle,
  CircleDollarSign, ClipboardList, CreditCard, Gauge, LayoutDashboard,
  Gift, LogOut, Menu, Search, Settings, ShieldAlert, Users, Wallet,
  X, ArrowUpRight, RefreshCw, ShieldCheck, Sparkles, Clock3,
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
  { title: "WORKSPACE", items: [{ label: "Dashboard", icon: LayoutDashboard, allowed: allRoles }] },
  { title: "MEMBERS", items: [
    { label: "User directory", icon: Users, tab: "t-users", allowed: [...supportRoles, ...moderationRoles] },
    { label: "Support tickets", icon: Bell, tab: "t-support", allowed: supportRoles },
    { label: "Notifications", icon: Activity, tab: "t-notifications", allowed: supportRoles },
    { label: "Community chat", icon: MessageCircle, allowed: allRoles },
  ]},
  { title: "FINANCE", items: [
    { label: "Withdrawal review", icon: Wallet, tab: "t-pending", allowed: financeRoles },
    { label: "Withdrawal history", icon: CreditCard, tab: "t-history", allowed: financeRoles },
    { label: "Fees & limits", icon: Settings, tab: "t-fees", allowed: financeRoles },
    { label: "Finance & funds", icon: CircleDollarSign, tab: "t-finance", allowed: financeRoles },
    { label: "Rewards & bonuses", icon: Gift, tab: "t-rewards", allowed: financeRoles },
  ]},
  { title: "GROWTH", items: [
    { label: "Provider settings", icon: ClipboardList, tab: "t-providers", allowed: financeRoles },
    { label: "Offers & conversions", icon: Gauge, tab: "t-offers", allowed: [...financeRoles, ...moderationRoles] },
  ]},
  { title: "PROTECTION", items: [{ label: "Security & audit", icon: ShieldAlert, tab: "t-security", allowed: moderationRoles }] },
  { title: "ADMINISTRATION", items: [{ label: "Coin adjustments", icon: CircleDollarSign, allowed: ["owner"] }, { label: "Team & access", icon: Users, tab: "t-team", allowed: ["owner"] }, { label: "Site presentation", icon: Megaphone, allowed: ["owner"] }] },
];
type SiteSettings = { announcement_text: string; announcement_color: string; announcement_active: boolean; ticker_speed_ms: number; live_activity_enabled: boolean; announcement_background_color: string; announcement_text_color: string; announcement_font_size_px: number; announcement_font_weight: number; announcement_font_family: string; announcement_height_px: number; announcement_speed_ms: number; announcement_border_color: string; announcement_border_radius_px: number };
type AdminResponse = { error?: string; settings?: SiteSettings };
type Overview = {
  error?: string;
  stats?: { total_users?: number; total_completions?: number; total_credited_coins?: number; last_30_days_completions?: number; last_30_days_credited_coins?: number; pending_withdrawals?: number; paid_withdrawals?: number };
  pending_withdrawals?: Array<{ id: string; user_id: string; user_name: string; coins: number; method: string; fee_coins: number; net_coins: number; status: string; created_at: string }>;
  analytics?: { daily_activity?: Array<{ date: string; completions: number; credited_coins: number }> };
  finance?: { provider_accrued_cents?: number; provider_received_cents?: number; pending_revenue_cents?: number; cleared_funds_cents?: number; available_funds_cents?: number; reserved_withdrawal_funds_cents?: number; user_payable_cents?: number; negative_user_balance_coins?: number; users_with_negative_balance?: number; business_revenue_cents?: number; gross_margin_cents?: number; gross_margin_percent?: number | null; reward_issued_cents?: number; total_user_payouts_cents?: number; coins_per_usd?: number; funding_shortfall_cents?: number } | null;
};
const formatUsd = (cents?: number) => "$" + ((Number(cents || 0)) / 100).toFixed(2);

async function invokeAdmin<T = unknown>(body: Record<string, unknown>) {
  if (!supabase) throw new Error("Supabase configuration is missing.");
  const client = supabase;
  const invokeWithToken = (accessToken: string) =>
    client.functions.invoke<T>("earntaka-admin-withdrawals", {
      body,
      headers: { Authorization: `Bearer ${accessToken}` },
    });

  let { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    const refreshed = await supabase.auth.refreshSession();
    session = refreshed.data.session;
  }
  if (!session) throw new Error("Your admin session has expired. Sign in again, then save your announcement.");

  let result = await invokeWithToken(session.access_token);
  const status = result.error?.context instanceof Response ? result.error.context.status : undefined;
  if (status === 401) {
    const refreshed = await supabase.auth.refreshSession();
    if (refreshed.error || !refreshed.data.session) {
      throw new Error("Your admin session has expired. Sign in again, then save your announcement.");
    }
    result = await invokeWithToken(refreshed.data.session.access_token);
  }
  return result;
}

export default function Dashboard({ role, onSignOut }: { role: Role; onSignOut: () => void }) {
  const [active, setActive] = useState("Dashboard");
  const [search, setSearch] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState("");
  const [siteSettings, setSiteSettings] = useState<SiteSettings>({ announcement_text: "", announcement_color: "#16a34a", announcement_active: false, ticker_speed_ms: 28000, live_activity_enabled: true, announcement_background_color: "transparent", announcement_text_color: "#f0fdf4", announcement_font_size_px: 14, announcement_font_weight: 700, announcement_font_family: "inherit", announcement_height_px: 42, announcement_speed_ms: 28000, announcement_border_color: "transparent", announcement_border_radius_px: 0 });
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState("");
  const canSeeFinance = role === "owner" || role === "finance_manager";
  const loadOverview = useCallback(async () => {
    if (!supabase) { setOverviewError("Supabase configuration is missing."); setOverviewLoading(false); return; }
    setOverviewLoading(true); setOverviewError("");
    try {
      const { data, error } = await invokeAdmin<Overview>({ action: "dashboard_overview" });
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
    void invokeAdmin<AdminResponse>({ action: "get_site_settings" }).then(({ data, error }) => {
      if (error || !data?.settings) { setSettingsMessage("Could not load site presentation settings."); return; }
      setSiteSettings(data.settings);
    }).catch((error) => setSettingsMessage(error instanceof Error ? error.message : "Could not load site presentation settings."));
  }, [role, active]);
  async function saveSiteSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || role !== "owner") return;
    setSettingsBusy(true); setSettingsMessage("");
    try {
      const { data, error } = await invokeAdmin<AdminResponse>({ action: "update_site_settings", ...siteSettings });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (!data?.settings) throw new Error("The server returned no saved site settings.");
      setSiteSettings(data.settings);
      setSettingsMessage("Settings saved. The announcement and ticker update on the homepage within one minute.");
    } catch (error) { setSettingsMessage(error instanceof Error ? error.message : "Settings could not be saved."); }
    finally { setSettingsBusy(false); }
  }
  const visibleGroups = groups.map((group) => ({ ...group, items: group.items.filter((item) => item.allowed.includes(role)) })).filter((group) => group.items.length);
  const visibleWithdrawals = useMemo(() => (overview?.pending_withdrawals || []).filter((item) =>
    [item.id, item.user_name, item.method, item.status].join(" ").toLowerCase().includes(search.toLowerCase())
  ), [overview, search]);
  const stats = overview?.stats || {};
  const metrics = [
    { label: "Registered members", value: Number(stats.total_users || 0).toLocaleString(), Icon: Users, note: "Member accounts", tone: "green" },
    { label: "Offer completions", value: Number(stats.total_completions || 0).toLocaleString(), Icon: Activity, note: "All recorded completions", tone: "blue" },
    { label: "Last 30 days", value: Number(stats.last_30_days_completions || 0).toLocaleString(), Icon: Clock3, note: "Recent completions", tone: "amber" },
    { label: "30-day coins", value: Number(stats.last_30_days_credited_coins || 0).toLocaleString(), Icon: CircleDollarSign, note: "Coins credited recently", tone: "violet" },
    { label: "Coins awarded", value: Number(stats.total_credited_coins || 0).toLocaleString(), Icon: CircleDollarSign, note: "Total credited", tone: "violet" },
    ...(canSeeFinance ? [
      { label: "Pending cashouts", value: Number(stats.pending_withdrawals || 0).toLocaleString(), Icon: Wallet, note: "Requests to review", tone: "amber" },
    ] : []),
  ];
  const dailyActivity = overview?.analytics?.daily_activity || [];
  const maxDailyCompletions = Math.max(0, ...dailyActivity.map((day) => Number(day.completions || 0)));
  const activeItem = visibleGroups.flatMap((group) => group.items).find((item) => item.label === active);
  const roleLabel = role === "owner" ? "Owner" : role === "finance_manager" ? "Finance Manager" : role === "support_agent" ? "Support Agent" : "Moderator";
  function choose(label: string) { setActive(label); setMobileOpen(false); setNotice(""); }

  return <div className="admin-shell min-h-screen text-slate-100">
    {mobileOpen && <button aria-label="Close navigation overlay" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-30 bg-black/70 lg:hidden" />}
    <aside className={`admin-sidebar fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col transition-transform lg:translate-x-0 ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}>
      <div className="sidebar-brand flex h-[88px] items-center gap-3 px-5">
        <div className="brand-mark grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-lg font-black">ET</div>
        <div className="min-w-0"><div className="font-['Outfit',sans-serif] text-[23px] font-black tracking-[-1px]"><span className="text-white">Earn</span><span className="text-[#45e69b]">Taka</span></div><p className="mt-0.5 text-[9px] font-bold tracking-[.22em] text-emerald-300/60">CONTROL CENTER</p></div>
        <button aria-label="Close menu" onClick={() => setMobileOpen(false)} className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-white/10 lg:hidden"><X size={18}/></button>
      </div>
      <div className="mx-4 mb-3 rounded-xl border border-emerald-400/10 bg-emerald-400/[.05] px-3 py-2.5"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.15em] text-emerald-200"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px_#22c55e]"/> Workspace online</div><p className="mt-1 text-[10px] text-slate-500">Secure administrator access</p></div>
      <nav aria-label="Admin navigation" className="admin-nav flex-1 space-y-5 overflow-y-auto px-3 py-3">
        {visibleGroups.map((group) => <div key={group.title}>
          <p className="mb-2 px-3 text-[9px] font-extrabold tracking-[.2em] text-slate-600">{group.title}</p>
          <div className="space-y-1">{group.items.map((item) => {
            const Icon = item.icon; const selected = active === item.label;
            return <button key={item.label} onClick={() => choose(item.label)} className={`nav-link flex w-full items-center gap-3 rounded-xl px-3 py-[11px] text-left text-[12px] transition ${selected ? "nav-link-active font-semibold text-white" : "text-slate-400 hover:bg-white/[.045] hover:text-slate-100"}`}>
              <Icon size={16} strokeWidth={1.8}/><span className="flex-1">{item.label}</span>{selected && <span className="h-1.5 w-1.5 rounded-full bg-emerald-300"/>}
            </button>;
          })}</div>
        </div>)}
      </nav>
      <div className="sidebar-profile p-4">
        <div className="flex items-center gap-3 rounded-2xl border border-white/[.07] bg-white/[.035] p-3">
          <div className="brand-mark grid h-10 w-10 place-items-center rounded-xl text-xs font-black">ET</div>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-white">EarnTaka Admin</p><p className="mt-0.5 truncate text-[10px] text-emerald-300">{roleLabel}</p></div>
          <button aria-label="Sign out" title="Sign out" onClick={onSignOut} className="rounded-lg p-2 text-slate-500 hover:bg-rose-500/10 hover:text-rose-300"><LogOut size={16}/></button>
        </div>
        <p className="mt-3 text-center text-[9px] text-slate-600">Protected workspace · role verified</p>
      </div>
    </aside>

    <div className="min-h-screen lg:pl-[264px]">
      <header className="admin-topbar sticky top-0 z-20">
        <div className="flex min-h-[76px] flex-wrap items-center gap-3 px-4 py-3 sm:px-7 xl:px-9">
          <button aria-label="Open navigation" onClick={() => setMobileOpen(true)} className="rounded-xl border border-white/10 bg-white/[.04] p-2.5 text-slate-300 lg:hidden"><Menu size={18}/></button>
          <div className="min-w-[130px] flex-1"><div className="flex items-center gap-2 text-[9px] font-bold uppercase tracking-[.18em] text-slate-600"><span>EarnTaka</span><ChevronRight size={11}/><span className="text-emerald-300">{active}</span></div><h1 className="mt-1 text-[17px] font-bold tracking-tight text-white">{active}</h1></div>
          {active === "Dashboard" && <div className="relative hidden w-full max-w-[270px] md:block"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search cashout requests" aria-label="Search withdrawal requests" className="top-search w-full rounded-xl py-2.5 pl-9 pr-3 text-xs outline-none"/></div>}
          <div className="flex items-center gap-2 rounded-xl border border-emerald-400/15 bg-emerald-400/[.06] px-3 py-2"><ShieldCheck size={14} className="text-emerald-300"/><span className="text-[10px] font-semibold text-emerald-100">{roleLabel}</span></div>
          {active === "Dashboard" && <button onClick={() => void loadOverview()} disabled={overviewLoading} title="Refresh dashboard" className="rounded-xl border border-white/10 bg-white/[.04] p-2.5 text-slate-300 hover:border-emerald-400/30 hover:text-emerald-200 disabled:opacity-40"><RefreshCw size={15} className={overviewLoading ? "animate-spin" : ""}/></button>}
        </div>
      </header>

      {active === "Coin adjustments" && role === "owner" ? <CoinAdjustments/> :
      active === "Site presentation" && role === "owner" ? (
        <main className="admin-content mx-auto max-w-4xl space-y-5 px-4 py-7 sm:px-7 xl:px-9">
          <section className="admin-panel rounded-3xl p-5 sm:p-7"><div className="mb-6 flex items-start gap-3"><div className="admin-icon-box"><Megaphone size={19}/></div><div><h2 className="text-base font-bold">Public announcement & activity ticker</h2><p className="mt-1 text-xs leading-5 text-slate-500">Control what visitors see on the EarnTaka homepage. These settings do not change wallet balances or finance rules.</p></div></div>
            <form onSubmit={saveSiteSettings} className="space-y-5">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-400">Announcement message <span className="font-normal text-slate-600">(max 240 characters)</span><textarea maxLength={240} value={siteSettings.announcement_text} onChange={e => setSiteSettings(v => ({ ...v, announcement_text: e.target.value }))} rows={2} placeholder="Write the announcement visitors will see…" className="admin-field mt-2 w-full rounded-xl p-3 text-sm"/></label>
                <div className="flex items-center justify-between"><span className="text-[10px] text-slate-600">{siteSettings.announcement_text.length}/240 characters</span><label className="admin-toggle !w-auto !py-2"><input type="checkbox" checked={siteSettings.announcement_active} onChange={e => setSiteSettings(v => ({ ...v, announcement_active: e.target.checked }))}/> Publish announcement</label></div>
              </div>

              <div className="rounded-2xl border border-emerald-400/10 bg-black/10 p-4">
                <div className="mb-3 flex items-center justify-between"><div><p className="text-xs font-bold text-white">Live preview</p><p className="mt-1 text-[10px] text-slate-500">Preview updates as you edit the settings.</p></div><span className="rounded-full border border-emerald-400/15 px-2 py-1 text-[9px] font-semibold text-emerald-300">RIGHT TO LEFT</span></div>
                <div className="admin-announcement-preview flex items-center overflow-hidden px-3" style={{ backgroundColor: siteSettings.announcement_background_color, color: siteSettings.announcement_text_color, fontSize: siteSettings.announcement_font_size_px + "px", fontWeight: siteSettings.announcement_font_weight, fontFamily: siteSettings.announcement_font_family, height: siteSettings.announcement_height_px + "px", borderColor: siteSettings.announcement_border_color, borderRadius: siteSettings.announcement_border_radius_px + "px" }}>
                  <div className="admin-announcement-preview-track" style={{ animationDuration: siteSettings.announcement_speed_ms + "ms" }}><span>{siteSettings.announcement_text || "Your announcement preview will appear here"}</span><span aria-hidden="true">{siteSettings.announcement_text || "Your announcement preview will appear here"}</span></div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2"><label className="block text-xs font-semibold text-slate-400">Background</label><select value={siteSettings.announcement_background_color === "transparent" ? "transparent" : "custom"} onChange={e => setSiteSettings(v => ({ ...v, announcement_background_color: e.target.value === "transparent" ? "transparent" : "#082319" }))} className="admin-field w-full rounded-xl p-3 text-xs"><option value="transparent">Transparent (recommended)</option><option value="custom">Custom solid colour</option></select>{siteSettings.announcement_background_color !== "transparent" && <input aria-label="Announcement background colour" type="color" value={siteSettings.announcement_background_color} onChange={e => setSiteSettings(v => ({ ...v, announcement_background_color: e.target.value }))} className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#061a12] p-1"/>}</div>
                <label className="block text-xs font-semibold text-slate-400">Text colour<input type="color" value={siteSettings.announcement_text_color === "transparent" ? "#f0fdf4" : siteSettings.announcement_text_color} onChange={e => setSiteSettings(v => ({ ...v, announcement_text_color: e.target.value }))} className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#061a12] p-1"/></label>
                <label className="block text-xs font-semibold text-slate-400">Font family<select value={siteSettings.announcement_font_family} onChange={e => setSiteSettings(v => ({ ...v, announcement_font_family: e.target.value }))} className="admin-field mt-2 w-full rounded-xl p-3 text-xs">{["inherit","Inter","Outfit","Arial","Georgia","system-ui"].map(font => <option key={font} value={font}>{font === "inherit" ? "Website default" : font}</option>)}</select></label>
                <label className="block text-xs font-semibold text-slate-400">Font weight<select value={siteSettings.announcement_font_weight} onChange={e => setSiteSettings(v => ({ ...v, announcement_font_weight: Number(e.target.value) }))} className="admin-field mt-2 w-full rounded-xl p-3 text-xs"><option value={400}>Regular</option><option value={500}>Medium</option><option value={600}>Semi-bold</option><option value={700}>Bold</option><option value={800}>Extra bold</option><option value={900}>Black</option></select></label>
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block text-xs font-semibold text-slate-400">Font size <span className="float-right text-emerald-300">{siteSettings.announcement_font_size_px}px</span><input type="range" min={10} max={32} step={1} value={siteSettings.announcement_font_size_px} onChange={e => setSiteSettings(v => ({ ...v, announcement_font_size_px: Number(e.target.value) }))} className="mt-3 w-full accent-emerald-400"/></label>
                <label className="block text-xs font-semibold text-slate-400">Banner height <span className="float-right text-emerald-300">{siteSettings.announcement_height_px}px</span><input type="range" min={24} max={100} step={2} value={siteSettings.announcement_height_px} onChange={e => setSiteSettings(v => ({ ...v, announcement_height_px: Number(e.target.value) }))} className="mt-3 w-full accent-emerald-400"/></label>
                <label className="block text-xs font-semibold text-slate-400">Scroll duration <span className="float-right text-emerald-300">{(siteSettings.announcement_speed_ms / 1000).toFixed(0)} seconds</span><input type="range" min={8000} max={90000} step={1000} value={siteSettings.announcement_speed_ms} onChange={e => setSiteSettings(v => ({ ...v, announcement_speed_ms: Number(e.target.value) }))} className="mt-3 w-full accent-emerald-400"/></label>
                <label className="block text-xs font-semibold text-slate-400">Corner radius <span className="float-right text-emerald-300">{siteSettings.announcement_border_radius_px}px</span><input type="range" min={0} max={40} step={1} value={siteSettings.announcement_border_radius_px} onChange={e => setSiteSettings(v => ({ ...v, announcement_border_radius_px: Number(e.target.value) }))} className="mt-3 w-full accent-emerald-400"/></label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2"><label className="block text-xs font-semibold text-slate-400">Border</label><select value={siteSettings.announcement_border_color === "transparent" ? "transparent" : "custom"} onChange={e => setSiteSettings(v => ({ ...v, announcement_border_color: e.target.value === "transparent" ? "transparent" : "#35e69a" }))} className="admin-field w-full rounded-xl p-3 text-xs"><option value="transparent">No border</option><option value="custom">Custom border colour</option></select>{siteSettings.announcement_border_color !== "transparent" && <input aria-label="Announcement border colour" type="color" value={siteSettings.announcement_border_color} onChange={e => setSiteSettings(v => ({ ...v, announcement_border_color: e.target.value }))} className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#061a12] p-1"/>}</div>
                <label className="block text-xs font-semibold text-slate-400">Activity ticker loop duration <span className="float-right text-emerald-300">{(siteSettings.ticker_speed_ms / 1000).toFixed(0)} seconds</span><input type="range" min={12000} max={300000} step={5000} value={siteSettings.ticker_speed_ms} onChange={e => setSiteSettings(v => ({ ...v, ticker_speed_ms: Number(e.target.value) }))} className="mt-3 w-full accent-emerald-400"/><span className="mt-1 block text-[10px] font-normal text-slate-500">Higher duration = slower scrolling. Adjust from 12 seconds up to 5 minutes.</span></label>
              </div>
              <label className="admin-toggle"><input type="checkbox" checked={siteSettings.live_activity_enabled} onChange={e => setSiteSettings(v => ({ ...v, live_activity_enabled: e.target.checked }))}/> Show live activity ticker</label>
              {settingsMessage && <p role="status" className="rounded-xl border border-white/10 p-3 text-xs text-slate-300">{settingsMessage}</p>}
              <button disabled={settingsBusy} className="admin-primary-btn rounded-xl px-5 py-3 text-sm font-bold disabled:opacity-50">{settingsBusy ? "Saving…" : "Save announcement settings"}</button>
            </form>
          </section>
        </main>
      ) : active === "Community chat" ? <main className="admin-content mx-auto max-w-5xl px-4 py-7 sm:px-7 xl:px-9"><CommunityChat/></main> :
      active === "Dashboard" ? (
        <main className="admin-content mx-auto max-w-[1680px] space-y-6 px-4 py-6 sm:px-7 xl:px-9">
          {notice && <div role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/[.06] px-4 py-3 text-xs text-emerald-100">{notice}</div>}
          {overviewError && <div role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[.06] px-4 py-3 text-xs text-rose-200">{overviewError}</div>}
          <section className="dashboard-welcome relative overflow-hidden rounded-[26px] p-6 sm:p-8">
            <div className="welcome-orb welcome-orb-one"/><div className="welcome-orb welcome-orb-two"/>
            <div className="relative z-10 flex flex-wrap items-end justify-between gap-5"><div className="max-w-2xl"><div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-200/20 bg-emerald-100/[.08] px-3 py-1.5 text-[9px] font-bold uppercase tracking-[.18em] text-emerald-100"><Sparkles size={12}/> Platform overview</div><h2 className="font-['Outfit',sans-serif] text-2xl font-bold tracking-tight text-white sm:text-[32px]">Welcome to your control center.</h2><p className="mt-2 max-w-xl text-xs leading-6 text-emerald-50/65 sm:text-sm">A clear view of member activity, rewards and platform finances — all in one place.</p></div><div className="flex items-center gap-2 rounded-xl border border-white/15 bg-black/10 px-3 py-2.5 text-[10px] font-medium text-emerald-50"><span className="h-2 w-2 rounded-full bg-emerald-300"/> Live admin data</div></div>
          </section>

          <section aria-label="Platform statistics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map(({ label, value, Icon, note, tone }) => <article key={label} className="metric-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between"><span className="text-[11px] font-semibold text-slate-400">{label}</span><span className={`metric-icon metric-${tone} grid h-9 w-9 place-items-center rounded-xl`}><Icon size={17}/></span></div>
              <strong className="mt-4 block text-[27px] font-bold tracking-tight text-white">{overviewLoading ? "—" : value}</strong><p className="mt-1 text-[10px] text-slate-600">{note}</p>
            </article>)}
          </section>

          <section aria-label="30-day verified activity trend" className="rounded-2xl border border-white/[.07] bg-white/[.025] p-4 sm:p-5">
            <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="section-eyebrow">ACTIVITY TREND</p><h3 className="mt-1 text-sm font-bold text-white">Verified completions · last 30 days</h3></div><span className="text-[10px] text-slate-500">{Number(stats.last_30_days_completions || 0).toLocaleString()} total</span></div>
            <div className="mt-4 flex h-24 items-end gap-1" role="img" aria-label="Daily verified offer completion bars for the last 30 days">
              {dailyActivity.map((day) => <div key={day.date} className="group relative flex h-full min-w-0 flex-1 items-end" title={`${day.date}: ${Number(day.completions || 0)} completions, ${Number(day.credited_coins || 0).toLocaleString()} coins`}>
                <div className="w-full rounded-t-sm bg-emerald-400/75" style={{ height: maxDailyCompletions > 0 ? `${Number(day.completions || 0) / maxDailyCompletions * 100}%` : "0%" }}/>
              </div>)}
            </div>
            <p className="mt-2 text-[10px] text-slate-500">Counts are based on credited provider events, not unverified or reversed postbacks.</p>
          </section>

          {canSeeFinance && <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="section-eyebrow">MONEY OVERVIEW</p><h3 className="mt-1 text-base font-bold text-white">Finance & funds</h3></div><p className="text-[10px] text-slate-500">USD ledger figures · 80 coins = $1.00 · pending provider revenue is not cleared cash</p></div>
            <div className="grid gap-3 xl:grid-cols-[1.15fr_2fr]">
              <article className="funds-feature rounded-2xl p-5 sm:p-6"><div className="flex items-center justify-between"><span className="text-xs font-semibold text-emerald-50/75">Cleared funds</span><span className="rounded-xl bg-white/10 p-2 text-emerald-100"><Wallet size={17}/></span></div><p className="mt-5 text-[clamp(2rem,4vw,2.8rem)] font-bold tracking-tight text-white">{overviewLoading ? "—" : formatUsd(overview?.finance?.cleared_funds_cents)}</p><p className="mt-2 text-[10px] leading-5 text-emerald-50/60">Money actually received and cleared for funding eligible user withdrawals.</p><div className="mt-5 flex items-center justify-between border-t border-white/15 pt-4 text-[10px] text-emerald-50/65"><span>Available to approve</span><strong className="text-sm text-white">{overviewLoading ? "—" : formatUsd(overview?.finance?.available_funds_cents)}</strong></div></article>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  ["Provider receivables", formatUsd(overview?.finance?.pending_revenue_cents), "Awaiting provider payment", "blue"],
                  ["Reserved for withdrawals", formatUsd(overview?.finance?.reserved_withdrawal_funds_cents), "Already committed", "violet"],
                  ["User payable", formatUsd(overview?.finance?.user_payable_cents), "Member liability", "amber"],
                  ["Funding shortfall", formatUsd(overview?.finance?.funding_shortfall_cents), "Unfunded payable amount", "rose"],
                  ["Gross margin after rewards", formatUsd(overview?.finance?.gross_margin_cents), `${overview?.finance?.gross_margin_percent == null ? "Margin not available" : `${Number(overview.finance.gross_margin_percent).toFixed(2)}% of accrued revenue`}`, "green"],
                  ["Rewards issued", formatUsd(overview?.finance?.reward_issued_cents), "Provider and bonus rewards · USD equivalent", "violet"],
                  ["LTC payouts recorded", formatUsd(overview?.finance?.total_user_payouts_cents), "Confirmed user payouts", "blue"],
                  ["Surplus before operating costs", formatUsd(overview?.finance?.business_revenue_cents), "Cleared funds less user liabilities", "green"],
                ].map(([label, value, note, tone]) => <article key={label} className="finance-tile rounded-2xl p-4"><div className="flex items-center justify-between gap-2"><p className="text-[10px] font-semibold text-slate-400">{label}</p><span className={`finance-dot dot-${tone}`}/></div><p className="mt-3 text-xl font-bold tracking-tight text-white">{overviewLoading ? "—" : value}</p><p className="mt-1 text-[9px] text-slate-600">{note}</p></article>)}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-white/[.07] bg-white/[.025] px-4 py-3"><p className="text-[10px] text-slate-500">Negative user balances</p><p className="mt-1 text-sm font-bold text-slate-200">{overviewLoading ? "—" : `${Number(overview?.finance?.negative_user_balance_coins || 0).toLocaleString()} coins`}</p></div><div className="rounded-xl border border-white/[.07] bg-white/[.025] px-4 py-3"><p className="text-[10px] text-slate-500">Users with negative balances</p><p className="mt-1 text-sm font-bold text-slate-200">{overviewLoading ? "—" : Number(overview?.finance?.users_with_negative_balance || 0).toLocaleString()}</p></div></div>
            <p className="text-[10px] text-slate-600">Record only provider payments that have actually cleared. User payouts remain Litecoin-only.</p>
          </section>}

          {canSeeFinance && <section className="admin-panel overflow-hidden rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[.07] px-5 py-4 sm:px-6"><div className="flex items-center gap-3"><div className="admin-icon-box"><Clock3 size={17}/></div><div><h3 className="text-sm font-bold text-white">Cashout requests</h3><p className="mt-1 text-[10px] text-slate-500">Requests awaiting review or cleared funds · Litecoin (LTC) only</p></div></div><button onClick={() => choose("Withdrawal review")} className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/20 bg-emerald-400/[.06] px-3 py-2 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-400/10">Review requests <ArrowUpRight size={13}/></button></div>
            <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-xs"><thead className="admin-table-head text-[9px] uppercase tracking-[.14em] text-slate-500"><tr>{["Request","Member","Status","Method","Coins","Net coins","Requested"].map((head) => <th key={head} className="px-5 py-3 font-bold">{head}</th>)}</tr></thead><tbody className="divide-y divide-white/[.055]">
              {visibleWithdrawals.map((item) => <tr key={item.id} className="transition hover:bg-white/[.025]"><td className="px-5 py-4 font-semibold text-slate-300">{item.id.slice(0,8)}</td><td className="px-5 py-4 text-slate-300">{item.user_name}</td><td className="px-5 py-4"><span className="inline-flex rounded-full border border-amber-300/15 bg-amber-300/[.07] px-2.5 py-1 text-[9px] font-semibold text-amber-200">{item.status === "approved" ? "Approved · reserved" : "Awaiting funds"}</span></td><td className="px-5 py-4"><span className="rounded-md bg-white/[.07] px-2 py-1 text-[9px] font-bold text-slate-300">LTC</span></td><td className="px-5 py-4 text-slate-300">{Number(item.coins).toLocaleString()}</td><td className="px-5 py-4 text-slate-300">{Number(item.net_coins).toLocaleString()}</td><td className="px-5 py-4 text-slate-500">{new Date(item.created_at).toLocaleString()}</td></tr>)}
            </tbody></table></div>
            {!overviewLoading && visibleWithdrawals.length === 0 && <div className="px-6 py-10 text-center text-xs text-slate-500">{search ? "No pending withdrawals match this search." : "No pending withdrawals."}</div>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[.07] px-5 py-3 text-[9px] text-slate-600"><span>{visibleWithdrawals.length} request(s) shown</span><span>Final payment requires cleared funds.</span></div>
          </section>}
          {!canSeeFinance && <section className="admin-panel rounded-2xl p-5"><h3 className="text-sm font-semibold">Your workspace</h3><p className="mt-2 text-xs leading-5 text-slate-400">Your role can access the member, support, notification or moderation modules shown in the sidebar. Financial controls are restricted to Owner and Finance Manager roles.</p></section>}
          <footer className="pb-4 text-center text-[9px] text-slate-700">EarnTaka · Secure platform administration</footer>
        </main>
      ) : (
        <main className="admin-content mx-auto max-w-[1600px] px-4 py-6 sm:px-7 xl:px-9">
          <section className="admin-panel overflow-hidden rounded-3xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[.07] px-5 py-4 sm:px-6"><div className="flex items-center gap-3"><div className="admin-icon-box">{activeItem ? <activeItem.icon size={18}/> : <LayoutDashboard size={18}/>}</div><div><h2 className="text-sm font-bold text-white">{active}</h2><p className="mt-1 text-[10px] text-slate-500">Secure EarnTaka administration module</p></div></div><a href="/admin-legacy.html" target="_blank" rel="noreferrer" className="text-[10px] font-semibold text-emerald-300 hover:text-emerald-200">Open standalone view ↗</a></div>
            <iframe key={active} title={active + " operations"} src={"/admin-legacy.html?embedded=1&tab=" + encodeURIComponent(activeItem?.tab || "t-overview")} className="block h-[calc(100vh-190px)] min-h-[680px] w-full bg-[#071b14]"/>
          </section>
        </main>
      )}
    </div>
  </div>;
}
