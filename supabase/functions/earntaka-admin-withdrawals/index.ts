import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ALLOWED_ORIGIN = "https://earntaka.pages.dev";
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function decryptDestination(value: string, base64Key: string): Promise<string> {
  if (!value?.startsWith("v1:")) return "[unsupported_encryption_format]";
  const parts = value.split(":");
  if (parts.length !== 3) return "[invalid_encryption_format]";
  const keyBytes = fromBase64(base64Key);
  if (keyBytes.length !== 32) throw new Error("Invalid encryption key length");
  const cryptoKey = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(parts[1]) },
    cryptoKey,
    fromBase64(parts[2]),
  );
  return new TextDecoder().decode(plain);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TICKET_STATUSES = new Set(["open", "in_progress", "resolved", "closed"]);
const WITHDRAWAL_METHODS = new Set(["BTC", "LTC", "bKash", "Nagad", "Mobile Recharge"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const origin = req.headers.get("Origin");
  if (origin && origin !== ALLOWED_ORIGIN) return jsonResponse({ error: "Origin not allowed" }, 403);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = Deno.env.get("EARNTAKA_ENCRYPTION_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !encryptionKey) {
    console.error("Admin function configuration missing");
    return jsonResponse({ error: "Server configuration error" }, 500);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return jsonResponse({ error: "Unauthorized" }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  const user = authData?.user;
  if (authError || !user) return jsonResponse({ error: "Unauthorized" }, 401);

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: adminRow, error: adminCheckError } = await adminClient
    .from("admin_users").select("user_id").eq("user_id", user.id).maybeSingle();
  if (adminCheckError) {
    console.error("Admin membership lookup failed", adminCheckError.message);
    return jsonResponse({ error: "Unable to verify administrator access" }, 500);
  }
  if (!adminRow) return jsonResponse({ error: "Forbidden" }, 403);

  const contentLength = Number(req.headers.get("Content-Length") || 0);
  if (contentLength > 32768) return jsonResponse({ error: "Request too large" }, 413);

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Invalid request body" }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";

  if (action === "withdrawal_details") {
    const withdrawalId = typeof body.withdrawal_id === "string" ? body.withdrawal_id.trim() : "";
    if (!UUID_RE.test(withdrawalId)) return jsonResponse({ error: "Invalid withdrawal_id" }, 400);
    const { data: withdrawal, error: withdrawalError } = await adminClient.from("withdrawals")
      .select("id, user_id, coins, method, destination_encrypted, fee_coins, net_coins, status, created_at")
      .eq("id", withdrawalId).maybeSingle();
    if (withdrawalError || !withdrawal) return jsonResponse({ error: "Withdrawal not found" }, 404);
    let destination = "[unable_to_decrypt]";
    try { destination = await decryptDestination(withdrawal.destination_encrypted, encryptionKey); } catch { /* Keep placeholder. */ }
    const [eventsR, ledgerR, securityR] = await Promise.all([
      adminClient.from("provider_events").select("id, provider, provider_transaction_id, coins, status, payload, created_at")
        .eq("user_id", withdrawal.user_id).order("created_at", { ascending: false }).limit(200),
      adminClient.from("ledger").select("id, coins, entry_type, description, created_at")
        .eq("user_id", withdrawal.user_id).order("created_at", { ascending: false }).limit(200),
      adminClient.from("security_events").select("event_type, observed_ip, ip_source, country_code, user_agent, vpn_proxy_status, created_at")
        .eq("user_id", withdrawal.user_id).order("created_at", { ascending: false }).limit(50),
    ]);
    if ([eventsR, ledgerR, securityR].some(r => r.error)) return jsonResponse({ error: "Withdrawal review details could not be loaded" }, 503);
    const observedIps = [...new Set((securityR.data || []).map(row => row.observed_ip).filter(Boolean))];
    let sharedIpOtherAccounts: number | null = observedIps.length ? null : 0;
    if (observedIps.length) {
      const { data: sharedRows, error: sharedError } = await adminClient.from("security_events")
        .select("user_id").in("observed_ip", observedIps).not("user_id", "is", null).limit(500);
      if (!sharedError) sharedIpOtherAccounts = new Set((sharedRows || [])
        .map(row => row.user_id).filter(id => id && id !== withdrawal.user_id)).size;
    }
    return jsonResponse({
      withdrawal: { id: withdrawal.id, user_id: withdrawal.user_id, coins: withdrawal.coins, method: withdrawal.method, destination, fee_coins: withdrawal.fee_coins, net_coins: withdrawal.net_coins, status: withdrawal.status, created_at: withdrawal.created_at },
      offer_events: eventsR.data || [], ledger_entries: ledgerR.data || [], security_events: securityR.data || [],
      shared_ip_other_accounts: sharedIpOtherAccounts,
    });
  }

  if (action === "dashboard_overview" || action === "list_pending") {
    const results = await Promise.all([
      adminClient.from("withdrawals")
        .select("id, user_id, coins, method, destination_encrypted, fee_coins, net_coins, status, admin_reference, rejection_reason, created_at, paid_at")
        .order("created_at", { ascending: false }).limit(100),
      adminClient.from("provider_events")
        .select("id, provider, provider_transaction_id, user_id, coins, status, payload, created_at")
        .order("created_at", { ascending: false }).limit(100),
      adminClient.from("support_tickets")
        .select("id, user_id, subject, message, status, admin_reply, created_at")
        .order("created_at", { ascending: false }).limit(100),
      adminClient.from("account_deletion_requests")
        .select("id, user_id, reason, status, created_at")
        .order("created_at", { ascending: false }).limit(100),
      adminClient.from("withdrawal_fee_config")
        .select("method, fee_coins, enabled, updated_at").order("method", { ascending: true }),
      adminClient.from("profiles")
        .select("id, display_name, created_at").order("created_at", { ascending: false }).limit(200),
      adminClient.from("profiles").select("id", { count: "exact", head: true }),
      adminClient.from("provider_settings").select("provider, display_name, enabled, public_note, updated_at").order("provider", { ascending: true }),
    ]);

    const labels = ["withdrawals", "provider events", "support tickets", "deletion requests", "fee configuration", "profiles", "user count", "provider settings"];
    const failed = results.findIndex((r) => r.error);
    if (failed !== -1) {
      console.error("Admin dashboard query failed", labels[failed], results[failed].error?.message);
      return jsonResponse({ error: "Dashboard data could not be loaded", failed_section: labels[failed] }, 503);
    }

    const [withdrawalsR, eventsR, ticketsR, deletionsR, feesR, profilesR, countR, providersR] = results;
    const withdrawals = withdrawalsR.data ?? [];
    const events = eventsR.data ?? [];
    const tickets = ticketsR.data ?? [];
    const deletions = deletionsR.data ?? [];
    const profiles = profilesR.data ?? [];
    const fees = feesR.data ?? [];
    const providers = providersR.data ?? [];
    const nameMap = new Map<string, string>();
    for (const p of profiles) nameMap.set(p.id, p.display_name || p.id.slice(0, 8));
    const userLabel = (id: string | null) => id ? (nameMap.get(id) || id.slice(0, 8)) : "Unmatched user";

    const pending = withdrawals.filter((w) => w.status === "pending");
    const pendingWithdrawals = await Promise.all(pending.map(async (row) => {
      let destination = "[unable_to_decrypt]";
      try {
        destination = await decryptDestination(row.destination_encrypted, encryptionKey);
      } catch (error) {
        console.error("A withdrawal destination could not be decrypted", row.id);
      }
      return {
        id: row.id, user_id: row.user_id, user_name: userLabel(row.user_id),
        coins: row.coins, method: row.method, destination,
        fee_coins: row.fee_coins, net_coins: row.net_coins,
        status: row.status, created_at: row.created_at,
      };
    }));

    if (action === "list_pending") return jsonResponse({ withdrawals: pendingWithdrawals });

    const history = withdrawals.map((w) => ({
      id: w.id, user_id: w.user_id, user_name: userLabel(w.user_id),
      coins: w.coins, method: w.method, fee_coins: w.fee_coins, net_coins: w.net_coins,
      status: w.status, admin_reference: w.admin_reference,
      rejection_reason: w.rejection_reason, created_at: w.created_at, paid_at: w.paid_at,
    }));
    const eventsWithNames = events.map((ev) => ({ ...ev, user_name: userLabel(ev.user_id) }));
    const ticketsWithNames = tickets.map((t) => ({ ...t, user_name: userLabel(t.user_id) }));
    const deletionsWithNames = deletions.map((d) => ({ ...d, user_name: userLabel(d.user_id) }));

    return jsonResponse({
      stats: {
        total_users: countR.count ?? 0,
        pending_withdrawals: pending.length,
        paid_withdrawals: history.filter((w) => w.status === "paid").length,
        total_completions: events.length,
        total_credited_coins: events.reduce((sum, ev) => sum + Number(ev.coins || 0), 0),
      },
      pending_withdrawals: pendingWithdrawals,
      all_withdrawals: history,
      provider_events: eventsWithNames,
      support_tickets: ticketsWithNames,
      deletion_requests: deletionsWithNames,
      fee_config: fees,
      providers,
    });
  }

  if (action === "reject" || action === "mark_paid") {
    const withdrawalId = typeof body.withdrawal_id === "string" ? body.withdrawal_id.trim() : "";
    if (!UUID_RE.test(withdrawalId)) return jsonResponse({ error: "Invalid withdrawal_id" }, 400);

    const rpcName = action === "reject" ? "reject_withdrawal" : "mark_withdrawal_paid";
    const args = action === "reject"
      ? { p_withdrawal_id: withdrawalId, p_admin_user_id: user.id,
          p_reason: typeof body.reason === "string" ? body.reason.trim() : "" }
      : { p_withdrawal_id: withdrawalId, p_admin_user_id: user.id,
          p_payment_reference: typeof body.payment_reference === "string" ? body.payment_reference.trim() : "" };

    const value = action === "reject" ? String(args.p_reason) : String(args.p_payment_reference);
    if (!value || value.length > (action === "reject" ? 500 : 200)) {
      return jsonResponse({ error: action === "reject" ? "A valid rejection reason is required" : "A valid payment reference is required" }, 400);
    }
    const { data, error } = await adminClient.rpc(rpcName, args);
    if (error) {
      console.error("Withdrawal action failed", action, error.message);
      return jsonResponse({ error: "Withdrawal could not be processed; verify its current status" }, 409);
    }
    return jsonResponse(data);
  }

  if (action === "reply_ticket") {
    const ticketId = typeof body.ticket_id === "string" ? body.ticket_id.trim() : "";
    const reply = typeof body.admin_reply === "string" ? body.admin_reply.trim() : "";
    const status = typeof body.status === "string" ? body.status.trim() : "resolved";
    if (!UUID_RE.test(ticketId) || reply.length < 1 || reply.length > 4000 || !TICKET_STATUSES.has(status)) {
      return jsonResponse({ error: "Invalid ticket ID, reply, or status" }, 400);
    }
    const { data, error } = await adminClient.from("support_tickets")
      .update({ admin_reply: reply, status, updated_at: new Date().toISOString() })
      .eq("id", ticketId).select("id").maybeSingle();
    if (error) {
      console.error("Ticket update failed", error.message);
      return jsonResponse({ error: "Ticket could not be updated" }, 500);
    }
    if (!data) return jsonResponse({ error: "Ticket not found" }, 404);
    return jsonResponse({ success: true });
  }

  if (action === "update_provider_setting") {
    const provider = typeof body.provider === "string" ? body.provider.trim() : "";
    const displayName = typeof body.display_name === "string" ? body.display_name.trim() : "";
    const publicNote = typeof body.public_note === "string" ? body.public_note.trim() : "";
    if (!new Set(["CPX Research", "Revenue Universe"]).has(provider) ||
        displayName.length < 1 || displayName.length > 80 ||
        publicNote.length > 300 || typeof body.enabled !== "boolean") {
      return jsonResponse({ error: "Invalid provider settings" }, 400);
    }
    const { data, error } = await adminClient.from("provider_settings")
      .update({ display_name: displayName, public_note: publicNote, enabled: body.enabled, updated_at: new Date().toISOString() })
      .eq("provider", provider).select("provider, display_name, enabled, public_note").maybeSingle();
    if (error || !data) return jsonResponse({ error: "Provider settings could not be saved" }, 500);
    return jsonResponse({ success: true, provider: data });
  }

  if (action === "delete_account") {
    const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
    if (!UUID_RE.test(requestId)) return jsonResponse({ error: "Invalid deletion request ID" }, 400);
    const { data: deletion, error: deletionError } = await adminClient.from("account_deletion_requests")
      .select("id, user_id, reason, status").eq("id", requestId).maybeSingle();
    if (deletionError || !deletion) return jsonResponse({ error: "Deletion request not found" }, 404);
    if (deletion.status !== "pending") return jsonResponse({ error: "This deletion request is no longer pending" }, 409);
    if (deletion.user_id === user.id) return jsonResponse({ error: "Administrators cannot delete their own account from this queue" }, 403);
    const { data: targetAdmin, error: targetAdminError } = await adminClient.from("admin_users")
      .select("user_id").eq("user_id", deletion.user_id).maybeSingle();
    if (targetAdminError) return jsonResponse({ error: "Could not verify target account permissions" }, 500);
    if (targetAdmin) return jsonResponse({ error: "An administrator account cannot be deleted from user requests" }, 403);
    const { data: pendingRows, error: pendingError } = await adminClient.from("withdrawals")
      .select("id").eq("user_id", deletion.user_id).in("status", ["pending", "approved"]).limit(1);
    if (pendingError) return jsonResponse({ error: "Could not verify outstanding payouts" }, 500);
    if (pendingRows?.length) return jsonResponse({ error: "Resolve the user's pending withdrawal before deleting the account" }, 409);
    const targetUserId = deletion.user_id;
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(targetUserId);
    if (deleteError) {
      console.error("Account deletion failed", deleteError.message);
      return jsonResponse({ error: "Account could not be deleted" }, 409);
    }
    const { error: auditError } = await adminClient.from("audit_logs").insert({
      admin_user_id: user.id, action: "delete_user_account", target_user_id: null,
      details: { target_user_id: targetUserId, deletion_request_id: requestId, reason: deletion.reason || null, financial_history_anonymized: true },
    });
    if (auditError) console.error("Account deleted but audit log write failed", auditError.message);
    return jsonResponse({ success: true, audit_logged: !auditError });
  }

  if (action === "update_fee_config") {
    const method = typeof body.method === "string" ? body.method.trim() : "";
    const feeCoins = body.fee_coins;
    const enabled = body.enabled;
    if (!WITHDRAWAL_METHODS.has(method) || typeof feeCoins !== "number" ||
        !Number.isSafeInteger(feeCoins) || feeCoins < 0 || feeCoins > 10000000 ||
        typeof enabled !== "boolean") {
      return jsonResponse({ error: "Invalid withdrawal method, fee, or enabled flag" }, 400);
    }
    const { data, error } = await adminClient.from("withdrawal_fee_config")
      .update({ fee_coins: feeCoins, enabled, updated_at: new Date().toISOString() })
      .eq("method", method).select("method, fee_coins, enabled").maybeSingle();
    if (error) {
      console.error("Fee configuration update failed", error.message);
      return jsonResponse({ error: "Fee configuration could not be updated" }, 500);
    }
    if (!data) return jsonResponse({ error: "Withdrawal method configuration not found" }, 404);
    return jsonResponse({ success: true, fee_config: data });
  }

  return jsonResponse({ error: "Invalid action" }, 400);
});