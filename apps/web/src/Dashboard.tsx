import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowDownLeft, ArrowRight, Bell, BookOpen, Check, ChevronRight, CircleHelp,
  Coins, ExternalLink, Gift, Headphones, Home, LogOut, Menu, RefreshCw,
  ShieldCheck, Sparkles, UserRound, Wallet, X,
} from "lucide-react";
import { useAuth } from "./contexts/AuthContext";
import { supabase } from "./lib/supabase";

type Tab = "earn" | "wallet" | "rewards" | "notifications" | "profile" | "help";
type Row = Record<string, any>;
const SUPABASE_URL = "https://mfzdowwfbrwbnrliprsx.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_D7GQEVwNmheMQKLXeuMYVA_W7UniOta";
const money = (coins: number) => (Math.max(0, Number(coins) || 0) / 100).toFixed(2);
const date = (value?: string) => value ? new Date(value).toLocaleString() : "—";

function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "success" | "error" }) {
  return <div className={`notice notice-${tone}`} role="status">{children}</div>;
}

function Empty({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><span className="empty-icon"><Gift size={20} /></span><strong>{title}</strong><p>{detail}</p></div>;
}

export default function Dashboard() {
  const { user, signOut } = useAuth();
  const [tab, setTab] = useState<Tab>("earn");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [balance, setBalance] = useState(0);
  const [profile, setProfile] = useState<Row | null>(null);
  const [ledger, setLedger] = useState<Row[]>([]);
  const [withdrawals, setWithdrawals] = useState<Row[]>([]);
  const [notifications, setNotifications] = useState<Row[]>([]);
  const [tickets, setTickets] = useState<Row[]>([]);
  const [offerwalls, setOfferwalls] = useState<Row[]>([]);
  const [fee, setFee] = useState<number | null>(null);
  const [coins, setCoins] = useState("50");
  const [destination, setDestination] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketMessage, setTicketMessage] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  const [deletion, setDeletion] = useState<Row | null>(null);

  const unread = useMemo(() => notifications.filter((item) => !item.read_at).length, [notifications]);
  const name = profile?.display_name || user?.user_metadata?.name || user?.email?.split("@")[0] || "Member";
  const initial = name.slice(0, 1).toUpperCase();

  async function loadData() {
    if (!user) return;
    setError("");
    const results = await Promise.allSettled([
      supabase.rpc("get_my_wallet_balance"),
      supabase.from("profiles").select("display_name, created_at").eq("id", user.id).maybeSingle(),
      supabase.from("ledger").select("*").order("created_at", { ascending: false }).limit(30),
      supabase.from("withdrawals").select("*").order("created_at", { ascending: false }).limit(30),
      supabase.from("user_notifications").select("id, title, body, read_at, created_at").order("created_at", { ascending: false }).limit(100),
      supabase.from("support_tickets").select("*").order("created_at", { ascending: false }).limit(50),
      supabase.from("account_deletion_requests").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1),
      supabase.from("withdrawal_fee_config").select("fee_coins").eq("enabled", true).eq("method", "LTC").maybeSingle(),
    ]);
    const [wallet, p, l, w, n, t, d, f] = results;
    if (wallet.status === "fulfilled" && !wallet.value.error) setBalance(Number(wallet.value.data) || 0);
    else setError("Your wallet balance could not be loaded. Refresh to try again.");
    if (p.status === "fulfilled" && !p.value.error) { setProfile(p.value.data); setDisplayName(p.value.data?.display_name || ""); }
    if (l.status === "fulfilled" && !l.value.error) setLedger(l.value.data || []);
    if (w.status === "fulfilled" && !w.value.error) setWithdrawals(w.value.data || []);
    if (n.status === "fulfilled" && !n.value.error) setNotifications(n.value.data || []);
    if (t.status === "fulfilled" && !t.value.error) setTickets(t.value.data || []);
    if (d.status === "fulfilled" && !d.value.error) setDeletion(d.value.data?.[0] || null);
    if (f.status === "fulfilled" && !f.value.error) setFee(f.value.data ? Number(f.value.data.fee_coins) || 0 : null);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (session?.access_token) {
        const response = await fetch(`${SUPABASE_URL}/functions/v1/earntaka-public-offerwalls`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: PUBLISHABLE_KEY },
          body: "{}",
        });
        const data = await response.json();
        if (response.ok) setOfferwalls(Array.isArray(data.providers) ? data.providers : []);
      }
    } catch { /* offerwall availability is independent of wallet access */ }
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    const run = async () => { await loadData(); };
    void run();
    const channel = supabase.channel(`user-notifications-${user?.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "user_notifications", filter: `user_id=eq.${user?.id}` }, () => {
        if (active) void loadData();
      }).subscribe();
    return () => { active = false; void supabase.removeChannel(channel); };
    // The user ID is the only identity dependency; loadData intentionally uses the current session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  function flash(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 4500);
  }

  async function refresh() {
    setLoading(true);
    await loadData();
    flash("Account data refreshed.");
  }

  async function submitWithdrawal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(coins);
    if (!Number.isInteger(amount) || amount < 50) return flash("The minimum withdrawal is 50 coins.");
    if (amount > balance) return flash("Your requested amount is greater than your available balance.");
    if (fee === null) return flash("Litecoin withdrawals are currently unavailable. Please try again later.");
    if (destination.trim().length < 20 || destination.trim().length > 120) return flash("Enter a valid Litecoin wallet address.");
    const net = amount - fee;
    if (net <= 0) return flash("The withdrawal amount must be higher than the fee.");
    if (!window.confirm(`Request ${amount} coins to your Litecoin wallet? Fee: ${fee} coins. Net: ${net} coins. This request is reviewed manually.`)) return;
    setBusy(true);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      if (!session) throw new Error("Please sign in again.");
      const response = await fetch(`${SUPABASE_URL}/functions/v1/earntaka-create-withdrawal`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}`, apikey: PUBLISHABLE_KEY },
        body: JSON.stringify({ request_key: crypto.randomUUID(), coins: amount, method: "LTC", destination: destination.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Withdrawal failed (${response.status}).`);
      setDestination("");
      flash("Withdrawal request submitted for manual review.");
      await loadData();
    } catch (err) { flash(err instanceof Error ? err.message : "Withdrawal request failed."); }
    finally { setBusy(false); }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = displayName.trim();
    if (value.length < 2 || value.length > 30 || !/^[\p{L}\p{N} ._-]+$/u.test(value)) return flash("Use 2–30 letters, numbers, spaces, dots, dashes or underscores.");
    setBusy(true);
    const { error: saveError } = await supabase.from("profiles").update({ display_name: value }).eq("id", user!.id);
    setBusy(false);
    if (saveError) return flash(saveError.message);
    flash("Profile updated.");
    await loadData();
  }

  async function submitTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ticketSubject.trim().length < 3 || ticketMessage.trim().length < 10) return flash("Add a subject (3+ characters) and message (10+ characters).");
    setBusy(true);
    const { error: ticketError } = await supabase.from("support_tickets").insert({ user_id: user!.id, subject: ticketSubject.trim(), message: ticketMessage.trim() });
    setBusy(false);
    if (ticketError) return flash(ticketError.message);
    setTicketSubject(""); setTicketMessage("");
    flash("Support ticket submitted.");
    await loadData();
  }

  async function markRead(id?: string) {
    let query = supabase.from("user_notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
    if (id) query = query.eq("id", id);
    const { error: updateError } = await query;
    if (updateError) return flash("Could not update notifications.");
    await loadData();
  }

  async function requestDeletion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deletion && deletion.status !== "rejected") return;
    if (!window.confirm("Submit a permanent account deletion request? This cannot be undone after processing.")) return;
    setBusy(true);
    const { error: deleteError } = await supabase.from("account_deletion_requests").insert({ user_id: user!.id, reason: deleteReason.trim().slice(0, 300) });
    setBusy(false);
    if (deleteError) return flash(deleteError.message);
    setDeleteReason("");
    flash("Account deletion request submitted.");
    await loadData();
  }

  const nav: { id: Tab; label: string; icon: typeof Home }[] = [
    { id: "earn", label: "Earn", icon: Home }, { id: "wallet", label: "Cashout", icon: Wallet },
    { id: "rewards", label: "Rewards", icon: Coins }, { id: "notifications", label: "Alerts", icon: Bell },
    { id: "profile", label: "Profile", icon: UserRound }, { id: "help", label: "Help", icon: Headphones },
  ];

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="/next/"><span className="brand-mark">ET</span><span>EarnTaka</span></a>
      <div className="sidebar-label">WORKSPACE</div>
      <nav>{nav.map(({ id, label, icon: Icon }) => <button key={id} className={tab === id ? "nav-item active" : "nav-item"} onClick={() => setTab(id)}><Icon size={18} /><span>{label}</span>{id === "notifications" && unread > 0 && <i>{unread}</i>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-trust"><ShieldCheck size={18} /><span>Verified rewards<br /><small>18+ members only</small></span></div><button className="nav-item" onClick={() => void signOut()}><LogOut size={18} /><span>Sign out</span></button></div>
    </aside>
    <div className="app-main">
      <header className="app-topbar">
        <div><span className="mobile-brand"><span className="brand-mark">ET</span> EarnTaka</span><span className="breadcrumb">Workspace <ChevronRight size={14} /> {nav.find(item => item.id === tab)?.label}</span></div>
        <div className="top-actions"><div className="top-balance"><Coins size={16} /> {balance.toLocaleString()} coins</div><button className="icon-button" aria-label="Refresh account" onClick={() => void refresh()}><RefreshCw size={17} /></button><button className="avatar" onClick={() => setTab("profile")} aria-label="Open profile">{initial}</button></div>
      </header>
      <main className="dashboard-content">
        {toast && <div className="toast" role="status">{toast}<button onClick={() => setToast("")} aria-label="Dismiss"><X size={15} /></button></div>}
        {error && <Notice tone="error">{error}</Notice>}
        {loading ? <div className="loading-card"><span className="spinner" /> Loading your secure account…</div> : <>
          {tab === "earn" && <section>
            <div className="welcome-banner"><div className="welcome-copy"><span className="eyebrow"><Sparkles size={13} /> YOUR REWARDS SPACE</span><h1>Welcome back, {name}.</h1><p>Find your next task, earn verified coins, and build your rewards balance.</p><button className="button button-primary" onClick={() => setTab("wallet")}>View cashout options <ArrowRight size={16} /></button></div><div className="banner-art"><div className="coin-orbit orbit-one" /><div className="coin-orbit orbit-two" /><div className="coin-center"><Coins size={38} /></div></div></div>
            <div className="stat-grid"><article className="stat-card"><span className="stat-icon green"><Wallet size={19} /></span><span className="stat-label">Available balance</span><strong>{balance.toLocaleString()} <small>coins</small></strong><p>${money(balance)} USD equivalent</p></article><article className="stat-card"><span className="stat-icon blue"><Gift size={19} /></span><span className="stat-label">Verified credits</span><strong>{ledger.filter(item => Number(item.coins) > 0).length}</strong><p>Recent reward entries</p></article><article className="stat-card"><span className="stat-icon gold"><ArrowDownLeft size={19} /></span><span className="stat-label">Withdrawal requests</span><strong>{withdrawals.length}</strong><p>Manual LTC payouts</p></article></div>
            <div className="section-heading"><div><h2>Available offerwalls</h2><p>Choose an approved partner and complete eligible tasks.</p></div><span className="live-tag"><span /> LIVE AVAILABILITY</span></div>
            {offerwalls.length ? <div className="offer-grid">{offerwalls.map((item, index) => <article className="offer-card" key={item.id || item.name || index}><div className="offer-logo"><Gift size={22} /></div><div className="offer-info"><strong>{item.name || "Partner offerwall"}</strong><p>{item.public_note || "Complete eligible partner tasks. Rewards are credited after verification."}</p></div><a className="button button-outline" href={item.offerwall_url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open partner <ExternalLink size={14} /></a></article>)}</div> : <Empty title="No offerwalls available right now" detail="Approved and tested partner offerwalls will appear here when they are activated. Please check back later." />}
            <div className="trust-note"><ShieldCheck size={18} /><p><strong>Rewards are verified, not guessed.</strong> Coins are credited only after a partner confirms a completed task. Opening an offerwall or clicking a button does not earn coins. Earnings and task availability are not guaranteed.</p></div>
            <div className="quick-grid"><button onClick={() => setTab("rewards")}><BookOpen size={19} /><span><strong>Reward history</strong><small>Review verified coin credits</small></span><ChevronRight size={17} /></button><button onClick={() => setTab("help")}><CircleHelp size={19} /><span><strong>Need assistance?</strong><small>Contact EarnTaka support</small></span><ChevronRight size={17} /></button></div>
          </section>}
          {tab === "wallet" && <section className="page-section"><div className="page-heading"><span className="eyebrow">YOUR WALLET</span><h1>Cashout</h1><p>Request a manual payout to your Litecoin wallet.</p></div><div className="wallet-summary"><div><span>Available coins</span><strong>{balance.toLocaleString()}</strong><small>${money(balance)} USD equivalent</small></div><div className="ltc-mark">Ł</div></div><div className="content-card"><div className="card-heading"><h2>Request a withdrawal</h2><span className="minimum-pill">Minimum 50 coins</span></div><Notice>100 coins = $1.00 USD. All user withdrawals are paid exclusively in Litecoin (LTC), after manual review and when sufficient cleared funds are available.</Notice><form className="form-grid" onSubmit={submitWithdrawal}><label>Payment method<input value="Litecoin (LTC)" disabled /></label><label>Coins to withdraw<input type="number" min="50" step="1" value={coins} onChange={event => setCoins(event.target.value)} required /></label><label className="full">Litecoin wallet address<input value={destination} onChange={event => setDestination(event.target.value)} minLength={20} maxLength={120} placeholder="Enter your LTC mainnet address" autoComplete="off" required /></label><div className="fee-preview"><span>Network / platform fee</span><strong>{fee === null ? "Unavailable" : `${fee} coins`}</strong><span>Estimated net payout</span><strong>{fee === null ? "—" : `${Math.max(0, Number(coins || 0) - fee)} coins ($${money(Math.max(0, Number(coins || 0) - fee))})`}</strong></div><button className="button button-primary full" disabled={busy || fee === null}>{busy ? "Submitting…" : "Submit withdrawal request"} <ArrowRight size={16} /></button></form></div><div className="content-card"><h2>Withdrawal history</h2>{withdrawals.length ? <div className="data-list">{withdrawals.map(item => <div className="data-row" key={item.id}><div><strong>{Number(item.coins).toLocaleString()} coins · {item.method}</strong><p>{date(item.created_at)} · Fee {Number(item.fee_coins) || 0} · Net {Number(item.net_coins) || 0}</p>{item.rejection_reason && <p className="danger-text">{item.rejection_reason}</p>}</div><span className={`status status-${item.status}`}>{item.status}</span></div>)}</div> : <Empty title="No withdrawals yet" detail="Your withdrawal requests and their review status will appear here." />}</div></section>}
          {tab === "rewards" && <section className="page-section"><div className="page-heading"><span className="eyebrow">TRANSACTION HISTORY</span><h1>Your rewards</h1><p>Every entry reflects a recorded wallet transaction.</p></div><div className="content-card"><div className="card-heading"><h2>Coin ledger</h2><button className="button button-outline" onClick={() => void refresh()}><RefreshCw size={14} /> Refresh</button></div>{ledger.length ? <div className="data-list">{ledger.map(item => <div className="data-row" key={item.id}><div><strong>{item.description || item.entry_type || "Wallet entry"}</strong><p>{date(item.created_at)} · {item.entry_type || "Transaction"}</p></div><strong className={Number(item.coins) >= 0 ? "positive" : "negative"}>{Number(item.coins) > 0 ? "+" : ""}{Number(item.coins).toLocaleString()} coins</strong></div>)}</div> : <Empty title="No reward entries yet" detail="Verified partner rewards and wallet adjustments will appear here." />}</div></section>}
          {tab === "notifications" && <section className="page-section"><div className="page-heading"><span className="eyebrow">ACCOUNT UPDATES</span><h1>Notifications</h1><p>Payment updates, reward alerts, and support replies.</p></div><div className="content-card"><div className="card-heading"><h2>Recent notifications</h2><button className="button button-outline" disabled={!unread} onClick={() => void markRead()}><Check size={14} /> Mark all read</button></div>{notifications.length ? <div className="data-list">{notifications.map(item => <div className="data-row notification-row" key={item.id}><div><strong>{item.title}</strong><p>{item.body}</p><small>{date(item.created_at)}</small></div><div className="notification-actions"><span className={item.read_at ? "read-tag" : "unread-tag"}>{item.read_at ? "Read" : "Unread"}</span>{!item.read_at && <button className="text-action" onClick={() => void markRead(item.id)}>Mark read</button>}</div></div>)}</div> : <Empty title="You're all caught up" detail="New account notifications will show up here." />}</div></section>}
          {tab === "profile" && <section className="page-section"><div className="page-heading"><span className="eyebrow">ACCOUNT SETTINGS</span><h1>Your profile</h1><p>Manage your account details and security.</p></div><div className="content-card profile-card"><div className="profile-avatar">{initial}</div><div><h2>{name}</h2><p>{user?.email}</p><span className="verified-tag"><ShieldCheck size={13} /> EarnTaka member · 18+</span></div></div><div className="content-card"><h2>Display name</h2><form className="form-grid" onSubmit={saveProfile}><label className="full">Your name<input value={displayName} onChange={event => setDisplayName(event.target.value)} minLength={2} maxLength={30} required /></label><button className="button button-primary" disabled={busy}>Save profile</button></form></div><div className="content-card danger-card"><h2>Delete account</h2><p>Submit a permanent account deletion request. The team will review and process it. Your account cannot be recovered after deletion is completed.</p>{deletion && <Notice tone={deletion.status === "rejected" ? "error" : "info"}>Latest request: {String(deletion.status).toUpperCase()} · {date(deletion.created_at)}</Notice>}<form className="form-grid" onSubmit={requestDeletion}><label className="full">Reason (optional)<input value={deleteReason} onChange={event => setDeleteReason(event.target.value)} maxLength={300} disabled={!!deletion && deletion.status !== "rejected"} /></label><button className="button button-danger" disabled={busy || (!!deletion && deletion.status !== "rejected")}>Request account deletion</button></form></div><button className="button button-outline signout-button" onClick={() => void signOut()}><LogOut size={16} /> Sign out</button></section>}
          {tab === "help" && <section className="page-section"><div className="page-heading"><span className="eyebrow">WE'RE HERE TO HELP</span><h1>Support center</h1><p>Send a message and follow replies from the EarnTaka team.</p></div><div className="content-card"><h2>Create a support ticket</h2><form className="form-grid" onSubmit={submitTicket}><label className="full">Subject<input value={ticketSubject} onChange={event => setTicketSubject(event.target.value)} minLength={3} maxLength={150} required placeholder="What do you need help with?" /></label><label className="full">Message<textarea value={ticketMessage} onChange={event => setTicketMessage(event.target.value)} minLength={10} maxLength={2000} required rows={5} placeholder="Describe the issue…" /></label><button className="button button-primary" disabled={busy}>Submit ticket</button></form></div><div className="content-card"><h2>Your support tickets</h2>{tickets.length ? <div className="data-list">{tickets.map(item => <div className="data-row" key={item.id}><div><strong>{item.subject}</strong><p>{item.message}</p>{item.admin_reply && <p className="reply-text">Support reply: {item.admin_reply}</p>}<small>{date(item.created_at)}</small></div><span className={`status status-${item.status}`}>{item.status}</span></div>)}</div> : <Empty title="No support tickets" detail="Your submitted requests and team replies will appear here." />}</div></section>}
        </>}
      </main>
      <footer className="app-footer"><span>© {new Date().getFullYear()} EarnTaka</span><span>100 coins = $1.00 USD · Manual LTC payouts only</span><a href="/terms.html">Terms</a><a href="/privacy.html">Privacy</a></footer>
    </div>
    <nav className="mobile-nav" aria-label="Main navigation">{nav.slice(0, 5).map(({ id, label, icon: Icon }) => <button key={id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}><Icon size={19} /><span>{label}</span>{id === "notifications" && unread > 0 && <i />}</button>)}</nav>
  </div>;
}
