import { useState, type FormEvent } from "react";
import { Link, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, ShieldCheck, Sparkles, Wallet, Zap } from "lucide-react";
import { useAuth } from "./contexts/AuthContext";
import { supabase } from "./lib/supabase";
import Dashboard from "./Dashboard";

function AuthPage({ mode }: { mode: "login" | "signup" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [ageAccepted, setAgeAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageError, setMessageError] = useState(false);
  const navigate = useNavigate();
  const signup = mode === "signup";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setMessageError(false);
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
          options: { data: { name: name.trim() }, emailRedirectTo: `${window.location.origin}/next/` },
        });
        if (error) {
          const detail = error.message.toLowerCase();
          if (detail.includes("rate limit") || detail.includes("email rate")) {
            throw new Error("Supabase's free email limit has been reached. Please wait before trying again. Email confirmation remains enabled.");
          }
          throw error;
        }
        setMessage(data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0
          ? "An account with this email may already exist. Please sign in."
          : "Account created. Check your email to confirm your address, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
        if (error) throw error;
        navigate("/account", { replace: true });
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authentication failed. Please try again.");
      setMessageError(true);
    } finally { setBusy(false); }
  }

  async function resetPassword() {
    if (!email.trim()) return setMessage("Enter your email address first.");
    setBusy(true); setMessage(""); setMessageError(false);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/next/reset-password`,
      });
      if (error) throw error;
      setMessage("If an account exists for this email, a password reset link has been sent.");
    } catch {
      setMessage("Could not send the reset email. Please try again later.");
      setMessageError(true);
    } finally { setBusy(false); }
  }

  return <main className="auth-layout">
    <div className="auth-brand"><Link className="brand" to="/"><span className="brand-mark">ET</span> EarnTaka</Link><span className="secure-label"><ShieldCheck size={14} /> SECURE MEMBER ACCESS</span></div>
    <section className="auth-card">
      <div className="auth-card-heading"><span className="eyebrow">{signup ? "START EARNING" : "GOOD TO SEE YOU"}</span><h1>{signup ? "Create your account" : "Welcome back"}</h1><p>{signup ? "Join a rewards community built around verified partner activity." : "Sign in to access your EarnTaka wallet and rewards."}</p></div>
      <form onSubmit={submit}>
        {signup && <label>Display name <span className="optional">Optional</span><input value={name} onChange={event => setName(event.target.value)} maxLength={30} autoComplete="nickname" placeholder="How should we address you?" /></label>}
        <label>Email address<input type="email" required value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" /></label>
        <label>Password<input type="password" required minLength={8} value={password} onChange={event => setPassword(event.target.value)} autoComplete={signup ? "new-password" : "current-password"} placeholder="At least 8 characters" /></label>
        {signup && <label className="auth-check"><input type="checkbox" checked={ageAccepted} onChange={event => setAgeAccepted(event.target.checked)} /><span>I am 18 or older and agree to the <a href="/terms.html" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy Policy</a>.</span></label>}
        {message && <div className={messageError ? "form-message error" : "form-message"} role="status">{message}</div>}
        <button className="button button-primary auth-submit" disabled={busy}>{busy ? "Please wait…" : signup ? "Create free account" : "Sign in"} <ArrowRight size={17} /></button>
      </form>
      {!signup && <button className="forgot-button" type="button" onClick={() => void resetPassword()} disabled={busy}>Forgot password?</button>}
      <p className="auth-switch">{signup ? "Already have an account?" : "New to EarnTaka?"} <Link to={signup ? "/login" : "/signup"}>{signup ? "Sign in" : "Create an account"}</Link></p>
      <div className="auth-security"><ShieldCheck size={17} /><span>18+ only · One account per person · Email confirmation required</span></div>
    </section>
    <p className="auth-footnote">EarnTaka never credits coins for clicks. Rewards are issued after partner verification.</p>
  </main>;
}

function ResetPasswordPage() {
  const { recoveryMode, updatePassword } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 8) return setMessage("Password must be at least 8 characters.");
    if (password !== confirm) return setMessage("Passwords do not match.");
    setBusy(true); setMessage("");
    try { await updatePassword(password); setDone(true); setMessage("Password updated. You can now sign in."); }
    catch { setMessage("The reset link may have expired. Request a new password reset email."); }
    finally { setBusy(false); }
  }
  return <main className="auth-layout"><div className="auth-brand"><Link className="brand" to="/"><span className="brand-mark">ET</span> EarnTaka</Link></div><section className="auth-card"><span className="eyebrow">ACCOUNT RECOVERY</span><h1>Choose a new password</h1><p className="auth-description">Use at least 8 characters for your new password.</p>{!recoveryMode && <div className="form-message error">Open this page from the password reset link sent to your email.</div>}<form onSubmit={submit}><label>New password<input type="password" minLength={8} required autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} /></label><label>Confirm new password<input type="password" minLength={8} required autoComplete="new-password" value={confirm} onChange={event => setConfirm(event.target.value)} /></label>{message && <div className="form-message" role="status">{message}</div>}<button className="button button-primary auth-submit" disabled={busy || !recoveryMode || done}>{busy ? "Updating…" : "Update password"}</button></form><p className="auth-switch"><Link to="/login">Return to sign in</Link></p></section></main>;
}

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <main className="landing"><div className="landing-top"><Link className="brand" to="/"><span className="brand-mark">ET</span> EarnTaka</Link></div><div className="loading-card">Checking your secure session…</div></main>;
  return <main className="landing">
    <header className="landing-top"><Link className="brand" to="/"><span className="brand-mark">ET</span> EarnTaka</Link><nav><a href="#how-it-works">How it works</a><a href="#trust">Our promise</a></nav><div className="landing-actions">{user ? <Link className="button button-primary" to="/account">Open dashboard <ArrowRight size={16} /></Link> : <><Link className="button button-quiet" to="/login">Sign in</Link><Link className="button button-primary" to="/signup">Join for free <ArrowRight size={16} /></Link></>}</div></header>
    <section className="landing-hero"><div className="hero-copy"><span className="eyebrow"><Sparkles size={14} /> A REWARDS PLATFORM BUILT ON VERIFICATION</span><h1>Your time has value.<br /><span>Make it count.</span></h1><p>Discover eligible surveys, offers, app installs and games from approved partners. Earn coins when your completed tasks are verified.</p><div className="hero-buttons">{user ? <Link className="button button-primary" to="/account">Go to your dashboard <ArrowRight size={17} /></Link> : <><Link className="button button-primary" to="/signup">Create your free account <ArrowRight size={17} /></Link><Link className="button button-quiet" to="/login">I already have an account</Link></>}</div><div className="hero-assurance"><span><CheckCircle2 size={15} /> Verified partner rewards</span><span><ShieldCheck size={15} /> Secure account access</span></div></div><div className="hero-visual"><div className="visual-glow" /><div className="visual-card visual-card-main"><div className="visual-card-top"><span>YOUR REWARDS</span><span className="visual-dot" /></div><div className="visual-coins"><span className="coin-symbol">◈</span><strong>Coins</strong></div><div className="visual-progress"><span /></div><div className="visual-foot"><span>Partner-verified activity</span><ShieldCheck size={16} /></div></div><div className="floating-chip chip-top"><Zap size={15} /> Verified tasks</div><div className="floating-chip chip-bottom"><Wallet size={15} /> Manual LTC cashout</div></div></section>
    <section className="conversion-strip"><div><strong>100</strong><span>coins</span></div><span className="conversion-equals">=</span><div><strong>$1.00</strong><span>USD equivalent</span></div><div className="conversion-divider" /><div><strong>50 coins</strong><span>minimum withdrawal</span></div><div className="conversion-divider" /><div><strong>Litecoin</strong><span>only payout method</span></div></section>
    <section id="how-it-works" className="landing-section"><div className="section-intro"><span className="eyebrow">SIMPLE BY DESIGN</span><h2>Earn through real partner activity.</h2><p>EarnTaka tracks verified task completions and keeps your rewards history transparent.</p></div><div className="feature-grid"><article><span className="feature-icon green"><Zap size={21} /></span><h3>Discover tasks</h3><p>Explore available surveys, offerwalls, app installs and games from approved partners.</p></article><article><span className="feature-icon blue"><ShieldCheck size={21} /></span><h3>Get verified</h3><p>Partners confirm eligible completions before coins are added to your wallet.</p></article><article><span className="feature-icon gold"><Wallet size={21} /></span><h3>Request a payout</h3><p>Request a manual Litecoin withdrawal from 50 coins. Fees are shown before submission.</p></article></div></section>
    <section id="trust" className="trust-section"><div><span className="eyebrow">OUR REWARDS PROMISE</span><h2>No fake balances.<br />No rewards for clicks.</h2><p>We credit rewards only after receiving a verified completion from a partner. Offer availability, earnings and withdrawal timing are not guaranteed. Every withdrawal request is reviewed manually.</p></div><div className="trust-checks"><div><CheckCircle2 size={18} /><span>Only partner-confirmed completions count</span></div><div><CheckCircle2 size={18} /><span>Transparent coin ledger and withdrawal history</span></div><div><CheckCircle2 size={18} /><span>18+ membership and one account per person</span></div><div><CheckCircle2 size={18} /><span>Litecoin (LTC) user payouts only</span></div></div></section>
    <footer className="landing-footer"><Link className="brand" to="/"><span className="brand-mark">ET</span> EarnTaka</Link><span>© {new Date().getFullYear()} EarnTaka · 18+ only</span><div><a href="/terms.html">Terms</a><a href="/privacy.html">Privacy</a></div></footer>
  </main>;
}

export default function App() {
  const { user } = useAuth();
  return <Routes>
    <Route path="/" element={<Home />} />
    <Route path="/login" element={user ? <Navigate to="/account" replace /> : <AuthPage mode="login" />} />
    <Route path="/signup" element={user ? <Navigate to="/account" replace /> : <AuthPage mode="signup" />} />
    <Route path="/reset-password" element={<ResetPasswordPage />} />
    <Route path="/account" element={user ? <Dashboard /> : <Navigate to="/login" replace />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}
