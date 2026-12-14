import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { ArrowDownCircle, ArrowUpCircle, RefreshCw, Search, ShieldCheck, Wallet } from "lucide-react";
import { supabase } from "../lib/supabase";

type UserOption = { id: string; email: string | null; display_name: string | null; created_at: string };
type Adjustment = { id: string; user_id: string | null; coins: number; description: string | null; created_at: string; user_email: string | null; user_name: string };
const panel = "rounded-2xl border border-[#17402f] bg-[#082319]";
const field = "mt-2 w-full rounded-xl border border-slate-700 bg-[#04110d] px-3 py-3 text-sm text-slate-100 outline-none focus:border-green-400";

export default function CoinAdjustments() {
  const [users, setUsers] = useState<UserOption[]>([]);
  const [history, setHistory] = useState<Adjustment[]>([]);
  const [currentAdminId, setCurrentAdminId] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [balance, setBalance] = useState<number | null>(null);
  const [direction, setDirection] = useState<"add" | "deduct">("add");
  const [amount, setAmount] = useState("100");
  const [reason, setReason] = useState("Admin testing adjustment");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [pendingRequestId, setPendingRequestId] = useState("");

  const selectedUser = users.find((item) => item.id === selectedId);
  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((item) => !q || [item.display_name, item.email, item.id].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [users, search]);

  const invoke = useCallback(async (body: Record<string, unknown>) => {
    if (!supabase) throw new Error("Admin app Supabase configuration is missing.");
    const { data, error } = await supabase.functions.invoke("earntaka-admin-withdrawals", { body });
    if (error) {
      const response = (error as { context?: unknown }).context;
      if (response instanceof Response) {
        const payload = await response.clone().json().catch(() => null) as { error?: string } | null;
        if (response.status === 403 && payload?.error === "Forbidden") {
          throw new Error("This signed-in account is not registered as an EarnTaka administrator. Sign out and sign in with the Owner account to use coin adjustments.");
        }
        if (payload?.error) throw new Error(payload.error);
      }
      throw new Error(error instanceof Error ? error.message : "The admin request failed. Please try again.");
    }
    if (data?.error) throw new Error(data.error);
    return data;
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setErrorMessage("");
    try {
      const [{ data: authData }, data] = await Promise.all([
        supabase!.auth.getUser(),
        invoke({ action: "coin_adjustment_data" }),
      ]);
      setCurrentAdminId(authData.user?.id || "");
      const nextUsers = (data.users || []) as UserOption[];
      setUsers(nextUsers);
      setHistory((data.adjustments || []) as Adjustment[]);
      setSelectedId((current) => current || authData.user?.id || nextUsers[0]?.id || "");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Coin adjustment data could not be loaded.");
    } finally { setLoading(false); }
  }, [invoke]);

  useEffect(() => { void load(); }, [load]);

  const loadBalance = useCallback(async (targetId: string) => {
    if (!targetId) { setBalance(null); return; }
    try {
      const data = await invoke({ action: "get_user_coin_balance", target_user_id: targetId });
      setBalance(Number(data.balance_coins || 0));
    } catch (error) {
      setBalance(null);
      setErrorMessage(error instanceof Error ? error.message : "Wallet balance could not be loaded.");
    }
  }, [invoke]);

  useEffect(() => { void loadBalance(selectedId); }, [selectedId, loadBalance]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedAmount = Number(amount);
    if (!selectedId || !Number.isSafeInteger(parsedAmount) || parsedAmount < 1 || parsedAmount > 1000000) {
      setErrorMessage("Enter an amount from 1 to 1,000,000 coins.");
      return;
    }
    if (reason.trim().length < 5 || reason.trim().length > 300) {
      setErrorMessage("Add a reason between 5 and 300 characters.");
      return;
    }
    const delta = direction === "add" ? parsedAmount : -parsedAmount;
    const requestId = pendingRequestId || crypto.randomUUID();
    setPendingRequestId(requestId);
    setBusy(true); setMessage(""); setErrorMessage("");
    try {
      const data = await invoke({
        action: "adjust_user_coins", target_user_id: selectedId,
        delta_coins: delta, reason: reason.trim(), request_id: requestId,
      });
      setBalance(Number(data.adjustment?.balance_coins ?? 0));
      setMessage(`${parsedAmount.toLocaleString()} coins ${direction === "add" ? "added to" : "deducted from"} ${selectedUser?.display_name || selectedUser?.email || "the selected account"}.`);
      setPendingRequestId("");
      await load();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Coin adjustment failed.");
    } finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-7 sm:py-8">
    <section className={panel + " p-5 sm:p-6"}>
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-green-400/10 p-3 text-green-300"><Wallet size={21}/></span>
        <div><h2 className="text-base font-semibold">Admin coin adjustment</h2><p className="mt-1 text-xs leading-5 text-slate-400">Add or deduct coins from your own wallet or any registered member to test EarnTaka flows.</p></div>
        <button onClick={() => void load()} disabled={loading} className="ml-auto rounded-lg border border-slate-700 p-2 text-slate-300 hover:bg-white/[0.04] disabled:opacity-50" title="Refresh"><RefreshCw size={16}/></button>
      </div>
      <div className="mt-5 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3 text-xs leading-5 text-amber-100">
        <strong>Important:</strong> These are real wallet ledger adjustments, not sandbox coins. They change the selected user’s wallet and user-payable balance. Withdrawals remain subject to the cleared-provider-funds check; never use test adjustments to represent provider earnings or money received.
      </div>
      {errorMessage && <p role="alert" className="mt-4 rounded-lg border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs text-rose-200">{errorMessage}</p>}
      {message && <p role="status" className="mt-4 rounded-lg border border-emerald-400/20 bg-emerald-400/[0.06] p-3 text-xs text-emerald-200">{message}</p>}
      <form onSubmit={submit} className="mt-5 space-y-4">
        <div>
          <label htmlFor="coin-user-search" className="text-xs font-medium text-slate-300">Find an account</label>
          <div className="relative mt-2"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"/><input id="coin-user-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or user ID" className={field + " mt-0 pl-9"}/></div>
          <select value={selectedId} onChange={(e) => { setSelectedId(e.target.value); setPendingRequestId(""); }} className={field} required>
            <option value="">Select a user account</option>
            {filteredUsers.map((item) => <option key={item.id} value={item.id}>{item.display_name || item.email || item.id} · {item.email || item.id.slice(0,8)}{item.id === currentAdminId ? " (Your account)" : ""}</option>)}
          </select>
          <p className="mt-1 text-[10px] text-slate-500">{users.length.toLocaleString()} registered account(s) loaded. Only the Owner can use this tool.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#071b14] p-4">
            <p className="text-xs text-slate-500">Selected account balance</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-white">{balance === null ? "—" : balance.toLocaleString()} <span className="text-sm font-medium text-slate-400">coins</span></p>
            <p className="mt-1 truncate text-[10px] text-slate-500">{selectedUser?.email || selectedUser?.id || "Select an account"}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#071b14] p-4">
            <p className="text-xs text-slate-500">Adjustment type</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => { setDirection("add"); setPendingRequestId(""); }} className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-3 text-xs font-semibold ${direction === "add" ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200" : "border-slate-700 text-slate-400"}`}><ArrowUpCircle size={16}/> Add</button>
              <button type="button" onClick={() => { setDirection("deduct"); setPendingRequestId(""); }} className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-3 text-xs font-semibold ${direction === "deduct" ? "border-rose-400/40 bg-rose-400/10 text-rose-200" : "border-slate-700 text-slate-400"}`}><ArrowDownCircle size={16}/> Deduct</button>
            </div>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-xs font-medium text-slate-300">Coin amount
            <input type="number" min={1} max={1000000} step={1} value={amount} onChange={(e) => { setAmount(e.target.value); setPendingRequestId(""); }} className={field} required/>
          </label>
          <label className="block text-xs font-medium text-slate-300">Reason (required)
            <input value={reason} maxLength={300} onChange={(e) => { setReason(e.target.value); setPendingRequestId(""); }} className={field} required minLength={5} placeholder="e.g. Test wallet credit"/>
          </label>
        </div>
        <button disabled={busy || loading || !selectedId} className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-green-600 px-5 py-3 text-sm font-bold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50">
          <ShieldCheck size={17}/>{busy ? "Applying adjustment…" : `${direction === "add" ? "Add" : "Deduct"} ${Number(amount || 0).toLocaleString()} coins`}
        </button>
      </form>
    </section>

    <section className={panel + " overflow-hidden"}>
      <div className="border-b border-[#17402f] px-5 py-4"><h3 className="text-sm font-semibold">Recent admin adjustments</h3><p className="mt-1 text-xs text-slate-500">The latest 100 manual coin changes, with the target account and reason.</p></div>
      {loading ? <p className="p-6 text-xs text-slate-500">Loading adjustment history…</p> : history.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No admin coin adjustments yet.</p> : <div className="divide-y divide-slate-800/80">
        {history.map((item) => <article key={item.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
          <span className={`rounded-lg p-2 ${Number(item.coins) > 0 ? "bg-emerald-400/10 text-emerald-300" : "bg-rose-400/10 text-rose-300"}`}>{Number(item.coins) > 0 ? <ArrowUpCircle size={17}/> : <ArrowDownCircle size={17}/>}</span>
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-slate-200">{item.user_name || item.user_email || "Account"}</p><p className="mt-1 break-words text-[11px] text-slate-500">{item.description || "No reason recorded"} · {new Date(item.created_at).toLocaleString()}</p></div>
          <strong className={`text-sm tabular-nums ${Number(item.coins) > 0 ? "text-emerald-300" : "text-rose-300"}`}>{Number(item.coins) > 0 ? "+" : ""}{Number(item.coins).toLocaleString()} coins</strong>
        </article>)}
      </div>}
    </section>
  </main>;
}
