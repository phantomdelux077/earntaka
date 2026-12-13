import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { supabase } from "../lib/supabase";
import Dashboard from "./Dashboard";

type Role = "owner" | "finance_manager" | "support_agent" | "moderator";
type Stage = "loading" | "config" | "signed_out" | "mfa_setup" | "mfa_challenge" | "ready" | "denied" | "error";

export default function App() {
  const [stage, setStage] = useState<Stage>("loading");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [mfaFactorId, setMfaFactorId] = useState("");
  const [mfaQrCode, setMfaQrCode] = useState("");
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaCode, setMfaCode] = useState("");

  const inspectSession = useCallback(async () => {
    if (!supabase) { setStage("config"); return; }
    const client = supabase;
    const { data: { session } } = await client.auth.getSession();
    if (!session) { setRole(null); setStage("signed_out"); return; }

    const { data: assurance, error: assuranceError } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assuranceError) throw assuranceError;
    if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2") {
      const { data: factors, error: factorsError } = await client.auth.mfa.listFactors();
      if (factorsError) throw factorsError;
      const verifiedTotp = factors.totp.find((factor) => factor.status === "verified");
      if (verifiedTotp) {
        setMfaFactorId(verifiedTotp.id);
        setMfaQrCode("");
        setMfaSecret("");
        setStage("mfa_challenge");
        return;
      }
      for (const factor of factors.totp) {
        if (factor.status !== "verified") {
          const { error } = await client.auth.mfa.unenroll({ factorId: factor.id });
          if (error) throw error;
        }
      }
      const { data: enrollment, error: enrollmentError } = await client.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "EarnTaka Admin",
      });
      if (enrollmentError) throw enrollmentError;
      setMfaFactorId(enrollment.id);
      setMfaQrCode(enrollment.totp.qr_code);
      setMfaSecret(enrollment.totp.secret);
      setStage("mfa_setup");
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
      if (status(membershipError) === 403) {
        await client.auth.signOut();
        setMessage("This account does not have permission to open the admin workspace.");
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
  }, []);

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

  async function verifyMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !mfaFactorId) return;
    setBusy(true);
    setMessage("");
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId: mfaFactorId });
      if (challengeError) throw challengeError;
      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: mfaFactorId,
        challengeId: challenge.id,
        code: mfaCode.trim(),
      });
      if (verifyError) throw verifyError;
      setMfaCode("");
      setMfaQrCode("");
      setMfaSecret("");
      await inspectSession();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authenticator verification failed.");
    } finally {
      setBusy(false);
    }
  }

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
      <section className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#082319] p-7 shadow-2xl sm:p-9">
        <header className="mb-8 flex items-center justify-between gap-3">
          <div className="inline-block font-['Outfit',_'Segoe_UI',_Roboto,_Arial,_sans-serif] text-[32px] font-black leading-none tracking-[-1px]">
            <div><span className="text-white">Earn</span><span className="text-transparent [-webkit-text-stroke:1.6px_#22e58a]">Taka</span></div>
            <span className="mt-2 block h-[6px] w-[110px] rounded-md bg-gradient-to-r from-[#22e58a] to-transparent" aria-hidden="true" />
          </div>
          <p className="text-xs text-slate-400">Admin workspace</p>
        </header>
        {stage === "loading" && <p className="text-slate-300">Checking administrator session…</p>}
        {stage === "config" && <Notice title="Configuration required">Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the admin app environment.</Notice>}
        {(stage === "mfa_setup" || stage === "mfa_challenge") && <>
          <h1 className="text-2xl font-bold">{stage === "mfa_setup" ? "Secure your admin account" : "Verify your identity"}</h1>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            {stage === "mfa_setup"
              ? "Administrator accounts must use an authenticator app. Scan this QR code with Google Authenticator, Microsoft Authenticator or another TOTP app. Keep the setup key private."
              : "Enter the current six-digit code from your authenticator app to continue to the admin workspace."}
          </p>
          {stage === "mfa_setup" && mfaQrCode && <div className="mt-5 rounded-xl bg-white p-4 text-center"><img src={mfaQrCode} alt="Authenticator setup QR code" className="mx-auto h-52 w-52 max-w-full" /></div>}
          {stage === "mfa_setup" && mfaSecret && <div className="mt-4 rounded-xl border border-slate-700 bg-[#04110d] p-3"><p className="text-xs text-slate-400">Manual setup key</p><code className="mt-2 block break-all text-sm text-emerald-200">{mfaSecret}</code></div>}
          <form onSubmit={verifyMfa} className="mt-5 space-y-4">
            <label htmlFor="admin-mfa-code" className="block text-sm font-medium text-slate-300">Authenticator code
              <input id="admin-mfa-code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,8}" maxLength={8} required value={mfaCode} onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 8))} className="mt-2 w-full rounded-lg border border-slate-700 bg-[#04110d] px-3 py-3 text-center text-xl tracking-[.35em] text-white outline-none focus:border-green-400" />
            </label>
            <button disabled={busy || mfaCode.length < 6} className="w-full rounded-lg bg-gradient-to-r from-emerald-500 to-green-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Verifying…" : stage === "mfa_setup" ? "Enable authenticator & continue" : "Verify & continue"}</button>
          </form>
          <button onClick={signOut} className="mt-3 w-full rounded-lg border border-slate-700 px-4 py-2.5 text-sm text-slate-300">Sign out</button>
        </>}
        {stage === "signed_out" && <>
          <h1 className="text-2xl font-bold">Sign in to EarnTaka Admin</h1>
          <p className="mt-2 text-sm text-slate-400">Use your admin account to manage EarnTaka. Your access level is checked securely.</p>
          <form onSubmit={signIn} className="mt-6 space-y-4">
            <Field label="Email" type="email" value={email} onChange={setEmail} />
            <Field label="Password" type="password" value={password} onChange={setPassword} />
            <button disabled={busy} className="w-full rounded-lg bg-gradient-to-r from-emerald-500 to-green-400 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">{busy ? "Signing in…" : "Sign in"}</button>
          </form>
        </>}
        {stage === "error" && <Notice title="Can't verify your admin access">{message}<button onClick={() => { setStage("loading"); void inspectSession().catch((error: unknown) => { setMessage(error instanceof Error ? error.message : "Verification failed."); setStage("error"); }); }} className="mt-4 block rounded-lg bg-green-400 px-4 py-2 text-sm font-semibold text-slate-950">Retry verification</button><button onClick={signOut} className="mt-2 block rounded-lg border border-slate-700 px-4 py-2 text-sm">Sign out</button></Notice>}
        {stage === "denied" && <Notice title="Access blocked">{message || "This account is not authorized for the EarnTaka admin workspace."}<button onClick={signOut} className="mt-4 block rounded-lg border border-slate-700 px-4 py-2 text-sm">Sign out</button></Notice>}
        {message && stage !== "denied" && <p role="alert" className="mt-4 rounded-lg border border-rose-400/20 bg-rose-400/10 p-3 text-sm text-rose-200">{message}</p>}
        <p className="mt-8 border-t border-slate-800 pt-5 text-xs leading-5 text-slate-500">Administrator access requires a valid password session and server-verified administrator membership with role-based permissions. Use a strong, unique password.</p>
      </section>
    </main>
  );
}

function Field({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (value: string) => void; type?: string }) {
  const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return <label htmlFor={id} className="block text-sm font-medium text-slate-300">{label}<input id={id} type={type} inputMode={label.includes("code") ? "numeric" : undefined} autoComplete={type === "password" ? "current-password" : "off"} required value={value} onChange={(event) => onChange(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-700 bg-[#04110d] px-3 py-3 text-white outline-none transition focus:border-green-400" /></label>;
}
function Notice({ title, children }: { title: string; children: ReactNode }) {
  return <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4"><h1 className="font-semibold text-amber-200">{title}</h1><div className="mt-2 text-sm leading-6 text-slate-300">{children}</div></div>;
}
