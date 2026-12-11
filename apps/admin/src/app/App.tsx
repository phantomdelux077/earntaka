import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { supabase } from "../lib/supabase";
import Dashboard from "./Dashboard";

type Role = "owner" | "finance_manager" | "support_agent" | "moderator";
type Stage = "loading" | "config" | "signed_out" | "mfa" | "ready" | "denied" | "error";
type MfaMode = "enroll" | "challenge";

export default function App() {
  const [stage, setStage] = useState<Stage>("loading");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [mfaMode, setMfaMode] = useState<MfaMode>("challenge");
  const [factorId, setFactorId] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [totpQrCode, setTotpQrCode] = useState("");
  const [totpSecret, setTotpSecret] = useState("");

  const startMfa = useCallback(async (client: NonNullable<typeof supabase>) => {
    const { data: factors, error: factorsError } = await client.auth.mfa.listFactors();
    if (factorsError) throw factorsError;
    const verified = factors.totp.find((factor) => factor.status === "verified");
    if (verified) {
      const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({ factorId: verified.id });
      if (challengeError) throw challengeError;
      setMfaMode("challenge");
      setFactorId(verified.id);
      setChallengeId(challenge.id);
      setTotpQrCode("");
      setTotpSecret("");
      setMessage("Enter the current code from your authenticator app to continue.");
      setStage("mfa");
      return;
    }

    // Remove stale, unverified enrollment attempts before starting a fresh setup.
    for (const factor of factors.totp) {
      if (factor.status !== "verified") {
        const { error } = await client.auth.mfa.unenroll({ factorId: factor.id });
        if (error) throw error;
      }
    }
    const { data: enrollment, error: enrollmentError } = await client.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "EarnTaka Admin Authenticator",
    });
    if (enrollmentError) throw enrollmentError;
    const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({ factorId: enrollment.id });
    if (challengeError) throw challengeError;
    setMfaMode("enroll");
    setFactorId(enrollment.id);
    setChallengeId(challenge.id);
    setTotpQrCode(enrollment.totp.qr_code);
    setTotpSecret(enrollment.totp.secret);
    setMessage("Set up an authenticator app, then enter its six-digit code to verify enrollment.");
    setStage("mfa");
  }, []);

  const inspectSession = useCallback(async () => {
    if (!supabase) { setStage("config"); return; }
    const client = supabase;
    const { data: { session } } = await client.auth.getSession();
    if (!session) { setRole(null); setStage("signed_out"); return; }

    const { data: assurance, error: assuranceError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError) throw assuranceError;
    if (assurance.currentLevel !== "aal2") {
      await startMfa(client);
      return;
    }

    const verifyMembership = () => client.functions.invoke("earntaka-admin-withdrawals", {
      body: { action: "admin_session_info" },
    });
    let { data: membership, error: membershipError } = await verifyMembership();
    const status = (error: typeof membershipError) =>
      error?.context instanceof Response ? error.context.status : undefined;
    if (membershipError && status(membershipError) === 401) {
      const { data: refreshed, error: refreshError } = await client.auth.refreshSession();
      if (!refreshError && refreshed.session) {
        ({ data: membership, error: membershipError } = await verifyMembership());
      }
    }

    if (membershipError) {
      if (status(membershipError) === 403 && membershipError.message !== "MFA_REQUIRED") {
        await client.auth.signOut();
        setMessage("This account is not authorized for the EarnTaka admin workspace.");
        setStage("denied");
      } else {
        setMessage("Administrator verification is temporarily unavailable. Your session has been kept safe. Please retry.");
        setStage("error");
      }
      return;
    }

    const memberRole = membership?.current_admin_role;
    const allowed = ["owner", "finance_manager", "support_agent", "moderator"];
    if (!allowed.includes(memberRole)) {
      await client.auth.signOut();
      setMessage("This account is not authorized for the EarnTaka admin workspace.");
      setStage("denied");
      return;
    }
    setRole(memberRole as Role);
    setStage("ready");
  }, [startMfa]);

  useEffect(() => {
    let alive = true;
    void inspectSession().catch((error: unknown) => {
      if (alive) {
        setMessage(error instanceof Error ? error.message : "Authentication could not be verified.");
        setStage("error");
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

  async function verifyMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !factorId || !challengeId) return;
    setBusy(true); setMessage("");
    try {
      const { error } = await supabase.auth.mfa.verify({
        factorId,
        challengeId,
        code: verificationCode.replace(/\s/g, ""),
      });
      if (error) throw error;
      const { error: refreshError } = await supabase.auth.refreshSession();
      if (refreshError) throw refreshError;
      setVerificationCode("");
      setTotpQrCode("");
      setTotpSecret("");
      await inspectSession();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authenticator verification failed.");
    } finally { setBusy(false); }
  }

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setRole(null); setStage("signed_out"); setMessage("");
    setFactorId(""); setChallengeId(""); setTotpQrCode(""); setTotpSecret("");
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
          <p className="mt-2 text-sm text-slate-400">Use your existing EarnTaka administrator account. Authenticator verification is required after password sign-in.</p>
          <form onSubmit={signIn} className="mt-6 space-y-4">
            <Field label="Email" type="email" value={email} onChange={setEmail} />
            <Field label="Password" type="password" value={password} onChange={setPassword} />
            <button disabled={busy} className="w-full rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Signing in…" : "Sign in"}</button>
          </form>
        </>}
        {stage === "mfa" && <>
          <h1 className="text-2xl font-bold">{mfaMode === "enroll" ? "Set up authenticator" : "Authenticator verification"}</h1>
          <p className="mt-2 text-sm text-slate-400">{message}</p>
          {totpQrCode && <div className="mt-5 rounded-xl bg-white p-4 text-center">
            <img src={totpQrCode} alt="Authenticator setup QR code" className="mx-auto h-48 w-48" />
            <p className="mt-3 break-all font-mono text-xs text-slate-900">Secret: {totpSecret}</p>
          </div>}
          <form onSubmit={verifyMfa} className="mt-6 space-y-4">
            <Field label="6-digit authenticator code" value={verificationCode} onChange={setVerificationCode} />
            <button disabled={busy || verificationCode.replace(/\s/g, "").length !== 6} className="w-full rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Verifying…" : "Verify and continue"}</button>
          </form>
          <button onClick={signOut} className="mt-3 rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300">Sign out</button>
        </>}
        {stage === "error" && <Notice title="Administrator verification unavailable">{message}<button onClick={() => { setStage("loading"); void inspectSession().catch((error: unknown) => { setMessage(error instanceof Error ? error.message : "Verification failed."); setStage("error"); }); }} className="mt-4 block rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950">Retry verification</button><button onClick={signOut} className="mt-2 block rounded-lg border border-slate-700 px-4 py-2 text-sm">Sign out</button></Notice>}
        {stage === "denied" && <Notice title="Access blocked">{message || "This account is not authorized for the EarnTaka admin workspace."}<button onClick={signOut} className="mt-4 block rounded-lg border border-slate-700 px-4 py-2 text-sm">Sign out</button></Notice>}
        {message && stage !== "denied" && stage !== "mfa" && <p role="alert" className="mt-4 rounded-lg border border-rose-400/20 bg-rose-400/10 p-3 text-sm text-rose-200">{message}</p>}
        <p className="mt-8 border-t border-slate-800 pt-5 text-xs leading-5 text-slate-500">Administrator access requires server-verified membership and a Supabase AAL2 authenticator session. Use a strong, unique password and keep your recovery method secure.</p>
      </section>
    </main>
  );
}

function Field({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (value: string) => void; type?: string }) {
  const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return <label htmlFor={id} className="block text-sm font-medium text-slate-300">{label}<input id={id} type={type} inputMode={label.includes("code") ? "numeric" : undefined} autoComplete={type === "password" ? "current-password" : "off"} required value={value} onChange={(event) => onChange(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-700 bg-[#070A12] px-3 py-3 text-white outline-none transition focus:border-cyan-400" /></label>;
}
function Notice({ title, children }: { title: string; children: ReactNode }) {
  return <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4"><h1 className="font-semibold text-amber-200">{title}</h1><div className="mt-2 text-sm leading-6 text-slate-300">{children}</div></div>;
}
