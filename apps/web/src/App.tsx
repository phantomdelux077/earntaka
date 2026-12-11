import { useState, type FormEvent } from "react";
import { Link, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { useAuth } from "./contexts/AuthContext";
import { supabase } from "./lib/supabase";

function AuthPage({ mode }: { mode: "login" | "signup" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [ageAccepted, setAgeAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const navigate = useNavigate();
  const signup = mode === "signup";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (password.length < 8) return setMessage("Password must be at least 8 characters.");
    if (signup && !ageAccepted) return setMessage("You must confirm that you are 18 or older and accept the Terms.");
    if (signup && name.trim() && !/^[\p{L}\p{N} ._-]{2,30}$/u.test(name.trim())) {
      return setMessage("Display name must be 2–30 valid characters.");
    }

    setBusy(true);
    try {
      if (signup) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            data: { name: name.trim() },
            emailRedirectTo: `${window.location.origin}/next/`,
          },
        });
        if (error) throw error;
        setMessage(data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0
          ? "An account with this email may already exist. Please sign in."
          : "Account created. Check your email to confirm your address, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (error) throw error;
        navigate("/account", { replace: true });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authentication failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    if (!email.trim()) return setMessage("Enter your email address first.");
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/next/reset-password`,
      });
      if (error) throw error;
      setMessage("If an account exists for this email, a password reset link has been sent.");
    } catch {
      setMessage("Could not send the reset email. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-wrap">
      <Link className="brand" to="/"><span className="brand-mark">ET</span> EarnTaka</Link>
      <section className="panel auth-panel">
        <p className="eyebrow">SECURE ACCOUNT ACCESS</p>
        <h1>{signup ? "Create your account" : "Welcome back"}</h1>
        <p className="muted">{signup ? "Join EarnTaka for free. Adults 18+ only." : "Sign in with your existing EarnTaka account."}</p>
        <form onSubmit={submit}>
          {signup && <label>Display name (optional)<input value={name} onChange={e => setName(e.target.value)} maxLength={30} autoComplete="nickname" /></label>}
          <label>Email address<input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" /></label>
          <label>Password<input type="password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} autoComplete={signup ? "new-password" : "current-password"} /></label>
          {signup && <label className="check"><input type="checkbox" checked={ageAccepted} onChange={e => setAgeAccepted(e.target.checked)} /> I am 18+ and agree to the <a href="/terms.html" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy Policy</a>.</label>}
          {message && <p className="notice" role="status">{message}</p>}
          <button className="primary" disabled={busy}>{busy ? "Please wait…" : signup ? "Create my account" : "Sign in securely"}</button>
        </form>
        {!signup && <button className="text-button" type="button" onClick={resetPassword} disabled={busy}>Forgot password?</button>}
        <p className="muted switch">{signup ? "Already registered?" : "New to EarnTaka?"} <Link to={signup ? "/login" : "/signup"}>{signup ? "Sign in" : "Create an account"}</Link></p>
      </section>
    </main>
  );
}

function ResetPasswordPage() {
  const { recoveryMode, updatePassword } = useAuth();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) return setMessage("Password must be at least 8 characters.");
    setBusy(true);
    setMessage("");
    try {
      await updatePassword(password);
      setMessage("Password updated successfully. You can now sign in.");
    } catch {
      setMessage("The reset link may have expired. Request a new password reset email.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-wrap"><section className="panel auth-panel">
    <Link className="brand" to="/"><span className="brand-mark">ET</span> EarnTaka</Link>
    <p className="eyebrow">ACCOUNT RECOVERY</p><h1>Choose a new password</h1>
    <p className="muted">Use at least 8 characters for your new password.</p>
    {!recoveryMode && <p className="notice">Open this page from the password reset link sent to your email.</p>}
    <form onSubmit={submit}>
      <label>New password<input type="password" minLength={8} required autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      {message && <p className="notice" role="status">{message}</p>}
      <button className="primary" disabled={busy || !recoveryMode}>{busy ? "Updating…" : "Update password"}</button>
    </form>
    <p className="muted switch"><Link to="/login">Return to sign in</Link></p>
  </section></main>;
}

function AccountPage() {
  const { user, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function logout() {
    setBusy(true);
    try { await signOut(); }
    catch { setMessage("Could not sign out. Please try again."); }
    finally { setBusy(false); }
  }
  return <main className="auth-wrap"><section className="panel">
    <p className="eyebrow">EARNTAKA ACCOUNT</p><h1>You are signed in</h1>
    <p className="muted">{user?.email}</p>
    <p className="notice">Your existing EarnTaka authentication is active. Your current wallet, offers, cashout and support services remain available on the current website while their redesigned screens are migrated.</p>
    {message && <p className="notice" role="status">{message}</p>}
    <button className="primary" onClick={() => void logout()} disabled={busy}>{busy ? "Signing out…" : "Sign out"}</button>
    <a className="text-button" href="/">Open current EarnTaka website</a>
  </section></main>;
}

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <main className="auth-wrap"><p className="muted">Checking your session…</p></main>;
  return <main className="auth-wrap"><section className="panel hero">
    <Link className="brand" to="/"><span className="brand-mark">ET</span> EarnTaka</Link>
    <p className="eyebrow">VERIFIED REWARDS</p><h1>Your time has value.<br /><span>Earn rewards.</span></h1>
    <p className="muted">Complete eligible partner tasks, earn verified coins, and request manual Litecoin withdrawals.</p>
    <div className="actions">{user ? <Link className="primary link-button" to="/account">My account</Link> : <><Link className="primary link-button" to="/signup">Create free account</Link><Link className="secondary link-button" to="/login">Sign in</Link></>}</div>
    <p className="fine">100 coins = $1.00 USD · Minimum withdrawal 50 coins · LTC payouts only</p>
  </section></main>;
}

export default function App() {
  const { user } = useAuth();
  return <Routes>
    <Route path="/" element={<Home />} />
    <Route path="/login" element={user ? <Navigate to="/account" replace /> : <AuthPage mode="login" />} />
    <Route path="/signup" element={user ? <Navigate to="/account" replace /> : <AuthPage mode="signup" />} />
    <Route path="/reset-password" element={<ResetPasswordPage />} />
    <Route path="/account" element={user ? <AccountPage /> : <Navigate to="/login" replace />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}