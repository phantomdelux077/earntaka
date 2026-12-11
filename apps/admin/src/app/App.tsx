import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "../lib/supabase";

type Role = "owner" | "finance_manager" | "support_agent" | "moderator";
type Stage = "loading" | "config" | "signed_out" | "mfa_setup" | "mfa_challenge" | "ready" | "denied";

export default function App() {
  const [stage, setStage] = useState<Stage>("loading");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [factorId, setFactorId] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [qrCode, setQrCode] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const inspectSession = useCallback(async () => {
    if (!supabase) { setStage("config"); return; }
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { setStage("signed_out"); return; }
    const { data: member, error: memberError } = await supabase
      .from("admin_users").select("role").eq("user_id", session.user.id).maybeSingle();
    if (memberError || !member) {
      await supabase.auth.signOut();
      setMessage("This account is not authorized for the EarnTaka admin workspace.");
      setStage("denied");
      return;
    }
    const allowed = ["owner", "finance_manager", "support_agent", "moderator"];
    if (!allowed.includes(member.role)) {
      await supabase.auth.signOut();
      setMessage("The administrator role is not recognized.");
      setStage("denied");
      return;
    }
    setRole(member.role as Role);
    const { data: aal, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalError) throw aalError;
    const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
    if (factorsError) throw factorsError;
    const verified = factors.totp.find((factor) => factor.status === "verified");
    if (!verified) {
      if (factors.totp.some((factor) => factor.status === "unverified")) {
        setMessage("An unfinished authenticator setup exists. Contact the system owner to reset the pending factor before continuing.");
        setStage("denied");
        return;
      }
      const enrolled = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "EarnTaka Admin" });
      if (enrolled.error) throw enrolled.error;
      setFactorId(enrolled.data.id);
      setQrCode(enrolled.data.totp.qr_code);
      setStage("mfa_setup");
      return;
    }
    setFactorId(verified.id);
    if (aal.currentLevel !== "aal2") {
      const challenge = await supabase.auth.mfa.challenge({ factorId: verified.id });
      if (challenge.error) throw challenge.error;
      setChallengeId(challenge.data.id);
      setStage("mfa_challenge");
      return;
    }
    setStage("ready");
  }, []);

  useEffect(() => {
    let alive = true;
    if (!supabase) { setStage("config"); return; }
    void inspectSession().catch((error: unknown) => {
      if (alive) { setMessage(error instanceof Error ? error.message : "Authentication could not be verified."); setStage("denied"); }
    });
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      window.setTimeout(() => {
        if (alive) void inspectSession().catch((error: unknown) => {
          if (alive) { setMessage(error instanceof Error ? error.message : "Session verification failed."); setStage("denied"); }
        });
      }, 0);
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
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

  async function verifyMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !factorId) return;
    setBusy(true); setMessage("");
    try {
      let challenge = challengeId;
      if (!challenge) {
        const result = await supabase.auth.mfa.challenge({ factorId });
        if (result.error) throw result.error;
        challenge = result.data.id;
      }
      const result = await supabase.auth.mfa.verify({ factorId, challengeId: challenge, code: code.trim() });
      if (result.error) throw result.error;
      setCode("");
      await inspectSession();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authenticator verification failed.");
    } finally { setBusy(false); }
  }

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setRole(null); setStage("signed_out"); setMessage("");
  }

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
            <button disabled={busy} className="w-full rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Signing in…" : "Sign in securely"}</button>
          </form>
        </>}
        {stage === "mfa_setup" && <>
          <h1 className="text-2xl font-bold">Set up authenticator</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">Scan this QR code with an authenticator app, then enter its current six-digit code. Admin access remains blocked until verification succeeds.</p>
          {qrCode && <img src={qrCode} alt="Authenticator enrollment QR code" className="mx-auto my-6 max-w-56 rounded-lg bg-white p-3" />}
          <form onSubmit={verifyMfa} className="space-y-4">
            <Field label="6-digit authenticator code" value={code} onChange={setCode} inputMode="numeric" />
            <button disabled={busy || code.trim().length < 6} className="w-full rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Verifying…" : "Verify and enable MFA"}</button>
          </form>
        </>}
        {stage === "mfa_challenge" && <>
          <h1 className="text-2xl font-bold">Two-factor verification</h1>
          <p className="mt-2 text-sm text-slate-400">Enter the current code from your verified authenticator app.</p>
          <form onSubmit={verifyMfa} className="mt-6 space-y-4">
            <Field label="6-digit authenticator code" value={code} onChange={setCode} inputMode="numeric" />
            <button disabled={busy || code.trim().length < 6} className="w-full rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Verifying…" : "Verify access"}</button>
          </form>
        </>}
        {stage === "ready" && <>
          <div className="mb-4 inline-flex rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-300">MFA verified · AAL2</div>
          <h1 className="text-2xl font-bold">Foundation security checks passed</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">Signed in with the <strong className="text-white">{role}</strong> role. The Dashboard page has not been built yet, as requested.</p>
          <button onClick={signOut} className="mt-6 rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-200 hover:bg-slate-800">Sign out</button>
        </>}
        {stage === "denied" && <Notice title="Access blocked">{message || "Administrator access could not be verified."}<button onClick={signOut} className="mt-4 block rounded-lg border border-slate-700 px-4 py-2 text-sm">Sign out</button></Notice>}
        {message && stage !== "denied" && <p role="alert" className="mt-4 rounded-lg border border-rose-400/20 bg-rose-400/10 p-3 text-sm text-rose-200">{message}</p>}
        <p className="mt-8 border-t border-slate-800 pt-5 text-xs leading-5 text-slate-500">Protected by Supabase Auth, administrator membership and TOTP MFA. This application does not contain provider secrets or service-role credentials.</p>
      </section>
    </main>
  );
}

function Field({ label, value, onChange, type = "text", inputMode }: { label: string; value: string; onChange: (value: string) => void; type?: string; inputMode?: "numeric" }) {
  const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return <label htmlFor={id} className="block text-sm font-medium text-slate-300">{label}<input id={id} type={type} inputMode={inputMode} autoComplete={type === "password" ? "current-password" : type === "email" ? "username" : "one-time-code"} required value={value} onChange={(event) => onChange(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-700 bg-[#070A12] px-3 py-3 text-white outline-none transition focus:border-cyan-400" /></label>;
}
function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4"><h1 className="font-semibold text-amber-200">{title}</h1><div className="mt-2 text-sm leading-6 text-slate-300">{children}</div></div>;
}
