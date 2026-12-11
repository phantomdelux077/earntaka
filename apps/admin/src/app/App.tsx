import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { supabase } from "../lib/supabase";
import Dashboard from "./Dashboard";

type Role = "owner" | "finance_manager" | "support_agent" | "moderator";
type Stage = "loading" | "config" | "signed_out" | "ready" | "denied";

export default function App() {
  const [stage, setStage] = useState<Stage>("loading");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const inspectSession = useCallback(async () => {
    if (!supabase) { setStage("config"); return; }
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { setRole(null); setStage("signed_out"); return; }
    const { data: membership, error: membershipError } = await supabase.functions.invoke("earntaka-admin-withdrawals", {
      body: { action: "admin_session_info" },
    });
    const memberRole = membership?.current_admin_role;
    const allowed = ["owner", "finance_manager", "support_agent", "moderator"];
    if (membershipError || !allowed.includes(memberRole)) {
      await supabase.auth.signOut();
      setMessage(membershipError?.message || "This account is not authorized for the EarnTaka admin workspace.");
      setStage("denied");
      return;
    }
    setRole(memberRole as Role);
    setStage("ready");
  }, []);

  useEffect(() => {
    let alive = true;
    void inspectSession().catch((error: unknown) => {
      if (alive) {
        setMessage(error instanceof Error ? error.message : "Authentication could not be verified.");
        setStage("denied");
      }
    });
    return () => { alive = false; };
  }, [inspectSession]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setMessage("");
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await inspectSession();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sign-in failed.");
    } finally { setBusy(false); }
  }

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setRole(null); setStage("signed_out"); setMessage("");
  }

  if (stage === "ready" && role) return <Dashboard role={role} onSignOut={signOut} />;

  return (
    <main className="min-h-screen grid place-items-center px-5 py-10">
      <section className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#0E1424] p-7 shadow-2xl sm:p-9">
        <header className="mb-8 flex items-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 font-black text-slate-950">ET</div>
          <div><p className="text-sm font-bold tracking-[0.18em] text-cyan-300">EARNTAKA</p><p className="text-xs text-slate-400">Secure administration</p></div>
        </header>
        {stage === "loading" && <p className="text-slate-300">Checking administrator session…</p>}
        {stage === "config" && <Notice title="Configuration required">Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the admin app environment.</Notice>}
        {stage === "signed_out" && <>
          <h1 className="text-2xl font-bold">Administrator sign in</h1>
          <p className="mt-2 text-sm text-slate-400">Use your existing EarnTaka administrator account.</p>
          <form onSubmit={signIn} className="mt-6 space-y-4">
            <Field label="Email" type="email" value={email} onChange={setEmail} />
            <Field label="Password" type="password" value={password} onChange={setPassword} />
            <button disabled={busy} className="w-full rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Signing in…" : "Sign in"}</button>
          </form>
        </>}
        {stage === "denied" && <Notice title="Access blocked">{message || "Administrator access could not be verified."}<button onClick={signOut} className="mt-4 block rounded-lg border border-slate-700 px-4 py-2 text-sm">Sign out</button></Notice>}
        {message && stage !== "denied" && <p role="alert" className="mt-4 rounded-lg border border-rose-400/20 bg-rose-400/10 p-3 text-sm text-rose-200">{message}</p>}
        <p className="mt-8 border-t border-slate-800 pt-5 text-xs leading-5 text-slate-500">Access is checked against the server-side EarnTaka administrator membership and role permissions. Use a strong, unique password.</p>
      </section>
    </main>
  );
}

function Field({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (value: string) => void; type?: string }) {
  const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return <label htmlFor={id} className="block text-sm font-medium text-slate-300">{label}<input id={id} type={type} autoComplete={type === "password" ? "current-password" : "username"} required value={value} onChange={(event) => onChange(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-700 bg-[#070A12] px-3 py-3 text-white outline-none transition focus:border-cyan-400" /></label>;
}
function Notice({ title, children }: { title: string; children: ReactNode }) {
  return <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4"><h1 className="font-semibold text-amber-200">{title}</h1><div className="mt-2 text-sm leading-6 text-slate-300">{children}</div></div>;
}
