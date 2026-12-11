import { useMemo, useState } from "react";
import {
  Activity, AlertTriangle, ArrowUpRight, Bell, CalendarDays,
  ChevronDown, ChevronRight, CircleDollarSign, ClipboardList,
  CreditCard, Download, FileSearch, Gauge, LayoutDashboard,
  LogOut, Menu, Search, Settings, ShieldAlert, ShieldCheck, Users, Wallet,
  X, Zap,
} from "lucide-react";
import { dashboardPreview } from "../mock/dashboard";

type Role = "owner" | "finance_manager" | "support_agent" | "moderator";
type NavItem = { label: string; icon: typeof LayoutDashboard; tab?: string; allowed: Role[] };
const allRoles: Role[] = ["owner", "finance_manager", "support_agent", "moderator"];
const financeRoles: Role[] = ["owner", "finance_manager"];
const supportRoles: Role[] = ["owner", "support_agent"];
const moderationRoles: Role[] = ["owner", "moderator"];
const groups: { title: string; items: NavItem[] }[] = [
  { title: "OVERVIEW", items: [{ label: "Dashboard", icon: LayoutDashboard, allowed: allRoles }] },
  { title: "MEMBERS", items: [
    { label: "User directory", icon: Users, tab: "t-users", allowed: [...supportRoles, ...moderationRoles] },
    { label: "Support tickets", icon: Bell, tab: "t-support", allowed: supportRoles },
    { label: "Notifications", icon: Activity, tab: "t-notifications", allowed: supportRoles },
  ]},
  { title: "FINANCE", items: [
    { label: "Withdrawal review", icon: Wallet, tab: "t-pending", allowed: financeRoles },
    { label: "Withdrawal history", icon: CreditCard, tab: "t-history", allowed: financeRoles },
    { label: "Fees & limits", icon: Settings, tab: "t-fees", allowed: financeRoles },
    { label: "Finance & funds", icon: CircleDollarSign, tab: "t-finance", allowed: financeRoles },
  ]},
  { title: "OFFERWALLS", items: [
    { label: "Provider settings", icon: ClipboardList, tab: "t-providers", allowed: financeRoles },
    { label: "Offers & conversions", icon: Gauge, tab: "t-offers", allowed: [...financeRoles, ...moderationRoles] },
  ]},
  { title: "SECURITY", items: [{ label: "Security & audit", icon: ShieldAlert, tab: "t-security", allowed: moderationRoles }] },
  { title: "ADMINISTRATION", items: [{ label: "Team & access", icon: Users, tab: "t-team", allowed: ["owner"] }] },
];
const kpiIcons = [CircleDollarSign, Users, Wallet, ClipboardList, ShieldAlert];

export default function Dashboard({ role, onSignOut }: { role: Role; onSignOut: () => void }) {
  const [active, setActive] = useState("Dashboard");
  const [search, setSearch] = useState("");
  const [range, setRange] = useState("Last 7 days");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const visibleGroups = groups.map((group) => ({ ...group, items: group.items.filter((item) => item.allowed.includes(role)) })).filter((group) => group.items.length);
  const visibleWithdrawals = useMemo(() => dashboardPreview.withdrawals.filter((item) =>
    [item.id, item.user, item.method, item.status].join(" ").toLowerCase().includes(search.toLowerCase())
  ), [search]);
  const activeItem = visibleGroups.flatMap((group) => group.items).find((item) => item.label === active);
  const title = active;
  const roleLabel = role === "owner" ? "Owner" : role === "finance_manager" ? "Finance Manager" : role === "support_agent" ? "Support Agent" : "Moderator";

  function choose(label: string) {
    setActive(label);
    setMobileOpen(false);
    setNotice("");
  }

  return <div className="min-h-screen bg-[#070A12] text-slate-100">
    {mobileOpen && <button aria-label="Close navigation overlay" onClick={() => setMobileOpen(false)} className="fixed inset-0 z-30 bg-black/70 lg:hidden" />}
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col border-r border-[#1B2336] bg-[#0A1020] transition-transform lg:translate-x-0 ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}>
      <div className="flex h-[76px] items-center gap-3 border-b border-[#1B2336] px-5">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 text-sm font-black text-slate-950 shadow-lg shadow-indigo-500/20">ET</div>
        <div><div className="text-sm font-extrabold tracking-[0.16em]">EARNTAKA</div><div className="text-[11px] text-slate-500">ADMIN WORKSPACE</div></div>
        <button aria-label="Close menu" onClick={() => setMobileOpen(false)} className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-slate-800 lg:hidden"><X size={18}/></button>
      </div>
      <nav aria-label="Admin navigation" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {visibleGroups.map((group) => <div key={group.title}>
          <p className="mb-2 px-3 text-[10px] font-bold tracking-[0.18em] text-slate-600">{group.title}</p>
          <div className="space-y-1">{group.items.map((item) => {
            const Icon = item.icon; const selected = active === item.label;
            return <button key={item.label} onClick={() => choose(item.label)} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] transition ${selected ? "bg-indigo-500/15 font-semibold text-cyan-200 ring-1 ring-indigo-400/20" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-100"}`}>
              <Icon size={17} strokeWidth={1.8}/><span className="flex-1">{item.label}</span>
              {item.badge && <span className={`rounded-md px-1.5 py-0.5 text-[10px] ${item.label === "Fraud & risk" ? "bg-rose-500/15 text-rose-300" : "bg-slate-800 text-slate-400"}`}>{item.label === "Withdrawals" ? "—" : item.badge}</span>}
            </button>;
          })}</div>
        </div>)}
      </nav>
      <div className="border-t border-[#1B2336] p-4">
        <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] p-3">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-cyan-400 text-xs font-bold text-slate-950">ET</div>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">EarnTaka Admin</p><p className="truncate text-[10px] text-slate-500">{roleLabel}</p></div>
          <button aria-label="Sign out" title="Sign out" onClick={onSignOut} className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-white"><LogOut size={16}/></button>
        </div>
        <p className="mt-3 text-center text-[10px] text-slate-600">Secure admin session · role verified</p>
      </div>
    </aside>

    <div className="min-h-screen lg:pl-[232px]">
      <header className="sticky top-0 z-20 border-b border-[#1B2336] bg-[#070A12]/90 backdrop-blur-xl">
        <div className="flex min-h-[76px] flex-wrap items-center gap-3 px-4 py-3 sm:px-7">
          <button aria-label="Open navigation" onClick={() => setMobileOpen(true)} className="rounded-lg border border-slate-800 p-2 text-slate-300 lg:hidden"><Menu size={18}/></button>
          <div className="min-w-[130px] flex-1"><h1 className="text-lg font-bold tracking-tight">{title}</h1><p className="text-[11px] text-slate-500">EarnTaka operations overview</p></div>
          <div className="relative hidden w-full max-w-[290px] md:block">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"/>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search users, transactions, offers…" aria-label="Search workspace preview" className="w-full rounded-lg border border-[#222D44] bg-[#0E1424] py-2.5 pl-9 pr-3 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-indigo-400"/>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-[#222D44] bg-[#0E1424] px-3 py-2 text-xs text-slate-300"><CalendarDays size={14} className="text-slate-500"/><select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Date range" className="bg-transparent outline-none"><option>Today</option><option>Last 7 days</option><option>Last 30 days</option><option>This month</option></select><ChevronDown size={13} className="text-slate-500"/></label>
          <a href="/admin-legacy.html" className="rounded-lg border border-slate-700 px-3.5 py-2.5 text-xs font-semibold text-slate-300 transition hover:border-cyan-400/40 hover:text-cyan-200">Legacy admin tools</a><button onClick={() => setNotice("Create action will be connected when its secure backend endpoint is ready.")} className="rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-400 px-3.5 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-indigo-500/10 transition hover:brightness-110">+ New announcement</button>
          <button aria-label="Notifications" onClick={() => setNotice("Notification center will be connected in the next build phase.")} className="relative rounded-lg border border-[#222D44] bg-[#0E1424] p-2.5 text-slate-400 hover:text-white"><Bell size={16}/><span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-cyan-400"/></button>
        </div>
      </header>

      {active === "Dashboard" ? (
      <main className="mx-auto max-w-[1600px] space-y-6 px-4 py-6 sm:px-7 sm:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-emerald-400"/><span className="text-xs font-medium text-slate-400">Workspace ready</span><span className="text-xs text-slate-600">· Updated moments ago</span></div><h2 className="mt-2 text-2xl font-bold tracking-tight">Good to see you.</h2><p className="mt-1 text-sm text-slate-500">Here’s what’s happening across your rewards platform.</p></div>
          <div className="rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-3 py-2 text-[11px] font-semibold text-amber-200"><AlertTriangle size={13} className="mr-1.5 inline"/> DEMO DATA · NOT LIVE FINANCIALS</div>
        </div>

        {notice && <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-indigo-400/20 bg-indigo-400/[0.07] px-4 py-3 text-xs text-indigo-100"><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Dismiss message"><X size={15}/></button></div>}
        {active !== "Dashboard" && <div className="rounded-2xl border border-[#1B2336] bg-[#0E1424] p-6"><h3 className="text-lg font-semibold">{active}</h3><p className="mt-2 text-sm text-slate-400">This module is listed in the navigation, but its production data and secure actions have not been connected yet. The dashboard below remains a preview.</p><button onClick={() => choose("Dashboard")} className="mt-4 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800">Return to dashboard</button></div>}

        <section aria-label="Key performance indicators" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {dashboardPreview.kpis.map((kpi, index) => { const Icon = kpiIcons[index]; return <article key={kpi.label} className="rounded-2xl border border-[#1B2336] bg-[#0E1424] p-4 transition hover:-translate-y-0.5 hover:border-indigo-400/30">
            <div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-400">{kpi.label}</span><span className="rounded-lg bg-indigo-400/10 p-2 text-indigo-300"><Icon size={16}/></span></div>
            <div className="mt-4 flex items-end justify-between gap-2"><strong className="text-[clamp(1.35rem,2vw,1.8rem)] font-bold tracking-tight">{kpi.value}</strong><span className={`mb-1 flex items-center gap-0.5 text-[10px] font-semibold ${kpi.trend === "warning" ? "text-amber-300" : "text-emerald-300"}`}>{kpi.trend === "warning" ? <AlertTriangle size={12}/> : <ArrowUpRight size={12}/>} {kpi.change}</span></div>
            <p className="mt-2 text-[10px] text-slate-600">{kpi.note}</p>
          </article>; })}
        </section>

        <section className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,0.9fr)]">
          <article className="rounded-2xl border border-[#1B2336] bg-[#0E1424] p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-sm font-semibold">Revenue vs. payouts</h3><p className="mt-1 text-xs text-slate-500">Illustrative weekly comparison · USD</p></div><button onClick={() => setNotice("Chart export will be enabled when live analytics are connected.")} className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:text-white" aria-label="Export chart"><Download size={15}/></button></div>
            <div className="mt-6 flex flex-wrap gap-4 text-[11px] text-slate-400"><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-sm bg-indigo-400"/>Revenue</span><span className="flex items-center gap-2"><i className="h-2 w-2 rounded-sm bg-cyan-300"/>Payouts</span></div>
            <div className="mt-4 grid h-[210px] grid-cols-7 items-end gap-2 border-b border-l border-slate-800 px-3 pb-0 pt-4 sm:gap-4">
              {dashboardPreview.revenue.map((item) => <div key={item.day} className="flex h-full flex-col justify-end"><div className="flex h-full items-end justify-center gap-1.5">{/* Demo chart bars only */}<div title={`Revenue index ${item.revenue}`} style={{ height: `${item.revenue}%` }} className="w-[42%] max-w-7 rounded-t bg-gradient-to-t from-indigo-600 to-indigo-400"/><div title={`Payout index ${item.payouts}`} style={{ height: `${item.payouts}%` }} className="w-[42%] max-w-7 rounded-t bg-gradient-to-t from-cyan-700 to-cyan-300"/></div><span className="mt-2 text-center text-[10px] text-slate-500">{item.day}</span></div>)}
            </div>
          </article>

          <article className="rounded-2xl border border-[#1B2336] bg-[#0E1424] p-5 sm:p-6">
            <div className="flex items-center justify-between"><div><h3 className="text-sm font-semibold">Fraud alerts</h3><p className="mt-1 text-xs text-slate-500">Risk monitoring preview</p></div><span className="rounded-full bg-rose-400/10 px-2.5 py-1 text-[10px] font-semibold text-rose-300">3 sample</span></div>
            <div className="mt-4 space-y-3">{dashboardPreview.alerts.map((alert) => <div key={alert.title} className="flex gap-3 border-b border-slate-800/80 pb-3 last:border-0 last:pb-0"><span className={`mt-0.5 rounded-lg p-2 ${alert.severity === "high" ? "bg-rose-400/10 text-rose-300" : alert.severity === "medium" ? "bg-amber-400/10 text-amber-300" : "bg-slate-700/50 text-slate-300"}`}><ShieldAlert size={15}/></span><div className="min-w-0 flex-1"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold">{alert.title}</p><span className="whitespace-nowrap text-[9px] text-slate-600">{alert.time}</span></div><p className="mt-1 text-[11px] leading-5 text-slate-500">{alert.detail}</p></div></div>)}</div>
            <button onClick={() => choose("Fraud & risk")} className="mt-4 w-full rounded-lg border border-slate-700 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.03]">View risk workspace <ChevronRight size={13} className="ml-1 inline"/></button>
          </article>
        </section>

        <section className="overflow-hidden rounded-2xl border border-[#1B2336] bg-[#0E1424]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1B2336] px-5 py-4 sm:px-6"><div><h3 className="text-sm font-semibold">Withdrawal queue</h3><p className="mt-1 text-xs text-slate-500">Sample rows · user payouts are LTC only</p></div><button onClick={() => choose("Withdrawals")} className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.04]">Open withdrawals <ChevronRight size={13} className="ml-1 inline"/></button></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-white/[0.02] text-[10px] uppercase tracking-wider text-slate-500"><tr>{["Request","User","Method","Amount","Risk","Status","Actions"].map((head) => <th key={head} className="px-5 py-3 font-semibold">{head}</th>)}</tr></thead><tbody className="divide-y divide-slate-800/80">{visibleWithdrawals.map((item) => <tr key={item.id} className="transition hover:bg-white/[0.02]"><td className="px-5 py-4 font-semibold text-slate-300">{item.id}</td><td className="px-5 py-4 text-slate-400">{item.user}</td><td className="px-5 py-4"><span className="rounded-md bg-slate-800 px-2 py-1 text-[10px] font-semibold">LTC</span></td><td className="px-5 py-4"><div className="font-semibold text-slate-200">{item.amount}</div><div className="mt-1 text-[10px] text-slate-500">{item.usd} demo equivalent</div></td><td className="px-5 py-4"><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${item.risk === "High" ? "bg-rose-400/10 text-rose-300" : item.risk === "Medium" ? "bg-amber-400/10 text-amber-300" : "bg-emerald-400/10 text-emerald-300"}`}>{item.risk}</span></td><td className="px-5 py-4 text-slate-400">{item.status}</td><td className="px-5 py-4"><div className="flex gap-2"><button disabled title="Connect the secured payout API before approving" className="cursor-not-allowed rounded-md border border-emerald-400/15 px-2.5 py-1.5 text-[10px] text-emerald-300/40">Approve</button><button disabled title="Connect the secured payout API before rejecting" className="cursor-not-allowed rounded-md border border-rose-400/15 px-2.5 py-1.5 text-[10px] text-rose-300/40">Reject</button></div></td></tr>)}</tbody></table></div>
          {visibleWithdrawals.length === 0 && <div className="px-6 py-10 text-center text-xs text-slate-500">No matching sample rows.</div>}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1B2336] px-5 py-3 text-[10px] text-slate-600"><span>Showing {visibleWithdrawals.length} sample rows</span><span>Live queue loads after the secure admin API is connected.</span></div>
        </section>
        <footer className="pb-4 text-center text-[10px] text-slate-700">EarnTaka Admin · Preview interface · No live financial action is enabled</footer>
      </main>
      ) : (
        <main className="px-3 py-4 sm:px-6 sm:py-6">
          <section className="overflow-hidden rounded-2xl border border-[#1B2336] bg-[#0E1424]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1B2336] px-4 py-3 sm:px-5">
              <div><p className="text-sm font-semibold">{active}</p><p className="mt-1 text-[11px] text-slate-500">Live EarnTaka operations · access remains enforced by the existing administrator API</p></div>
              <a href="/admin-legacy.html" target="_blank" rel="noreferrer" className="text-xs font-medium text-cyan-300 hover:text-cyan-200">Open in a separate tab</a>
            </div>
            <iframe key={active} title={active + " operations"} src={"/admin-legacy.html?embedded=1&tab=" + encodeURIComponent(activeItem?.tab || "t-overview")} className="block h-[calc(100vh-190px)] min-h-[680px] w-full bg-white" />
          </section>
        </main>
      )}
    </div>
  </div>;
}
