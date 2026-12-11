import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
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
    void inspectSession().catch((error: unknown) => {
      if (alive) { setMessage(error instanceof Error ? error.message : "Authentication could not be verified."); setStage("denied"); }
    });
    return () => { alive = false; };
  }, [inspectSession]);
