import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PRODUCTION_ORIGIN = "https://earntaka.pages.dev";
const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};

function getAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.port) return null;
    if (url.hostname === "earntaka.pages.dev" ||
        (url.hostname.endsWith(".earntaka.pages.dev") && url.hostname.length > ".earntaka.pages.dev".length)) {
      return origin;
    }
  } catch { /* Invalid Origin header. */ }
  return null;
}

function jsonResponse(body: unknown, status = 200, origin = PRODUCTION_ORIGIN) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Access-Control-Allow-Origin": origin, "Content-Type": "application/json" },
  });
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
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

async function encryptProviderSecret(secret: string, base64Key: string): Promise<string> {
  const keyBytes = fromBase64(base64Key);
  if (keyBytes.length !== 32) throw new Error("Invalid encryption key length");
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(secret));
  const bytes = new Uint8Array(encrypted);
  const combined = new Uint8Array(iv.length + bytes.length); combined.set(iv); combined.set(bytes, iv.length);
  let binary = ""; combined.forEach(byte => binary += String.fromCharCode(byte));
  return "v1:" + btoa(binary);
}

async function decryptProviderSecret(value: string, base64Key: string): Promise<string> {
  if (!value?.startsWith("v1:")) throw new Error("Unsupported provider credential format");
  const combined = fromBase64(value.slice(3));
  if (combined.length < 29) throw new Error("Invalid encrypted provider credential");
  const keyBytes = fromBase64(base64Key);
  if (keyBytes.length !== 32) throw new Error("Invalid encryption key length");
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: combined.slice(0,12) }, key, combined.slice(12));
  return new TextDecoder().decode(plain);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TICKET_STATUSES = new Set(["open", "in_progress", "resolved", "closed"]);
const WITHDRAWAL_METHODS = new Set(["LTC"]);

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const allowedOrigin = getAllowedOrigin(origin);
  const respond = (body: unknown, status = 200) => jsonResponse(body, status, allowedOrigin || PRODUCTION_ORIGIN);
  if (req.method === "OPTIONS") {
    if (origin && !allowedOrigin) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: { ...corsHeaders, "Access-Control-Allow-Origin": allowedOrigin || PRODUCTION_ORIGIN } });
  }
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  if (origin && !allowedOrigin) return respond({ error: "Origin not allowed" }, 403);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = Deno.env.get("EARNTAKA_ENCRYPTION_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !encryptionKey) {
    console.error("Admin function configuration missing");
    return respond({ error: "Server configuration error" }, 500);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return respond({ error: "Unauthorized" }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  const user = authData?.user;
  if (authError || !user) return respond({ error: "Unauthorized" }, 401);

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: adminRow, error: adminCheckError } = await adminClient
    .from("admin_users").select("user_id, role").eq("user_id", user.id).maybeSingle();
  if (adminCheckError) {
    console.error("Admin membership lookup failed", adminCheckError.message);
    return respond({ error: "Unable to verify administrator access" }, 500);
  }
  if (!adminRow) return respond({ error: "Forbidden" }, 403);

  const { data: assurance, error: assuranceError } = await userClient.auth.mfa.getAuthenticatorAssuranceLevel(
    authHeader.slice("Bearer ".length),
  );
  if (assuranceError) {
    console.error("Administrator MFA verification failed", assuranceError.message);
    return respond({ error: "Could not verify administrator MFA", code: "mfa_check_failed" }, 503);
  }
  if (assurance.currentLevel !== "aal2" || assurance.nextLevel !== "aal2") {
    return respond({ error: "Administrator authenticator verification is required", code: "mfa_required" }, 403);
  }


  const adminRole = adminRow.role || "moderator";
  const rolePermissions: Record<string, string[]> = {
    owner: ["*"],
    finance_manager: ["dashboard", "finance", "payouts", "providers", "fees", "offers", "history", "rewards"],
    support_agent: ["dashboard", "users", "support", "notifications"],
    moderator: ["dashboard", "users", "offers", "security", "audit"],
  };
  const hasPermission = (permission: string) =>
    rolePermissions[adminRole]?.includes("*") || rolePermissions[adminRole]?.includes(permission);
  const contentLength = Number(req.headers.get("Content-Length") || 0);
  if (contentLength > 32768) return respond({ error: "Request too large" }, 413);

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return respond({ error: "Invalid request body" }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return respond({ error: "Invalid JSON body" }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";

  const actionPermission: Record<string, string> = {
    admin_session_info: "dashboard",
    admin_workspace_data: "dashboard", admin_manage_team: "team",
    dashboard_overview: "dashboard", list_pending: "payouts", withdrawal_details: "payouts",
    approve: "payouts", mark_paid: "payouts", reject: "payouts", reply_ticket: "support",
    record_finance_transaction: "finance", update_provider_setting: "providers",
    update_fee_config: "fees", delete_account: "team",
    get_site_settings: "site_settings", update_site_settings: "site_settings",
    get_reward_admin: "rewards", save_reward_campaign: "rewards", update_reward_budget: "rewards",
    coin_adjustment_data: "coin_adjustments", get_user_coin_balance: "coin_adjustments",
    adjust_user_coins: "coin_adjustments",
  };
  const requiredPermission = actionPermission[action];
  if (requiredPermission && !hasPermission(requiredPermission)) {
    return respond({ error: "Your administrator role does not have permission to perform this action." }, 403);
  }


  const coinAdjustmentActions = new Set(["coin_adjustment_data", "get_user_coin_balance", "adjust_user_coins"]);
  if (coinAdjustmentActions.has(action) && adminRole !== "owner") {
    return respond({ error: "Only the Owner can adjust wallet coins for testing." }, 403);
  }

  if (action === "coin_adjustment_data") {
    const [profilesR, historyR] = await Promise.all([
      adminClient.from("profiles").select("id,display_name,created_at").order("created_at", { ascending: false }).limit(5000),
      adminClient.from("ledger").select("id,user_id,coins,description,created_at,reference_id")
        .eq("entry_type", "admin_adjustment").order("created_at", { ascending: false }).limit(100),
    ]);
    if (profilesR.error || historyR.error) {
      console.error("Coin adjustment workspace query failed", profilesR.error?.message, historyR.error?.message);
      return respond({ error: "Coin adjustment data could not be loaded." }, 503);
    }
    const authUsers = [];
    for (let page = 1; page <= 50; page++) {
      const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 100 });
      if (error) {
        console.error("Coin adjustment user directory query failed", error.message);
        return respond({ error: "User directory could not be loaded." }, 503);
      }
      const pageUsers = data?.users || [];
      authUsers.push(...pageUsers);
      if (pageUsers.length < 100) break;
    }
    const profiles = profilesR.data || [];
    const profileMap = new Map(profiles.map((profile) => [profile.id, profile]));
    const users = authUsers.map((authUser) => ({
      id: authUser.id,
      email: authUser.email || null,
      display_name: profileMap.get(authUser.id)?.display_name || null,
      created_at: authUser.created_at,
    }));
    const userMap = new Map(users.map((item) => [item.id, item]));
    const adjustments = (historyR.data || []).map((entry) => ({
      ...entry,
      user_email: userMap.get(entry.user_id)?.email || null,
      user_name: userMap.get(entry.user_id)?.display_name || userMap.get(entry.user_id)?.email || (entry.user_id || "").slice(0, 8),
    }));
    return respond({ success: true, users, adjustments });
  }

  if (action === "get_user_coin_balance") {
    const targetId = typeof body.target_user_id === "string" ? body.target_user_id.trim() : "";
    if (!UUID_RE.test(targetId)) return respond({ error: "Choose a valid user account." }, 400);
    const { data, error } = await adminClient.rpc("admin_get_user_coin_balance", {
      p_admin_user_id: user.id, p_target_user_id: targetId,
    });
    if (error) {
      console.error("Admin wallet balance lookup failed", error.message);
      return respond({ error: error.code === "P0002" ? "User account not found." : "Wallet balance could not be loaded." },
        error.code === "P0002" ? 404 : error.code === "42501" ? 403 : 503);
    }
    return respond({ success: true, target_user_id: targetId, balance_coins: Number(data || 0) });
  }

  if (action === "adjust_user_coins") {
    const targetId = typeof body.target_user_id === "string" ? body.target_user_id.trim() : "";
    const delta = body.delta_coins;
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
    if (!UUID_RE.test(targetId) || !UUID_RE.test(requestId) ||
        typeof delta !== "number" || !Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 1000000 ||
        reason.length < 5 || reason.length > 300) {
      return respond({ error: "Choose a user, enter a non-zero adjustment up to 1,000,000 coins, and provide a reason (5–300 characters)." }, 400);
    }
    const { data, error } = await adminClient.rpc("admin_adjust_user_coins", {
      p_admin_user_id: user.id, p_target_user_id: targetId,
      p_delta: delta, p_reason: reason, p_request_id: requestId,
    });
    if (error) {
      console.error("Admin coin adjustment failed", error.message);
      const status = error.code === "42501" ? 403 : error.code === "P0002" ? 404 : error.code === "23505" ? 409 : error.code === "22023" ? 400 : 500;
      return respond({ error: status === 403 ? "Only the Owner can adjust wallet coins." :
        status === 404 ? "User account not found." :
        status === 409 ? "This adjustment request was already used with different details." :
        status === 400 ? (error.message || "Invalid coin adjustment.") : "Coin adjustment could not be saved." }, status);
    }
    return respond({ success: true, adjustment: data });
  }



  if (action === "get_reward_admin") {
    const [campaignsR, budgetR, claimsR] = await Promise.all([
      adminClient.from("reward_campaigns").select("id,name,campaign_type,min_offer_value_cents,reward_coins,max_budget_cents,enabled,created_at,updated_at").order("min_offer_value_cents"),
      adminClient.from("reward_budget_settings").select("budget_percent,monthly_cap_cents,updated_at").eq("id",1).maybeSingle(),
      adminClient.from("reward_claims").select("id,user_id,campaign_id,provider,provider_transaction_id,offer_value_cents,reward_coins,status,created_at,claimed_at,reversed_at").order("created_at",{ascending:false}).limit(100),
    ]);
    if (campaignsR.error || budgetR.error || claimsR.error || !budgetR.data) {
      console.error("Reward administration data failed", campaignsR.error?.message, budgetR.error?.message, claimsR.error?.message);
      return respond({error:"Reward campaign data could not be loaded."},503);
    }
    return respond({success:true,campaigns:campaignsR.data || [],budget:budgetR.data,claims:claimsR.data || []});
  }

  if (action === "update_reward_budget") {
    const percent = body.budget_percent;
    const cap = body.monthly_cap_cents;
    if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > 50 ||
        !(cap === null || (typeof cap === "number" && Number.isSafeInteger(cap) && cap >= 0 && cap <= 1000000000))) {
      return respond({error:"Reward budget must be 0–50%; the optional monthly cap must be a non-negative USD-cent amount."},400);
    }
    const {data,error} = await adminClient.from("reward_budget_settings")
      .update({budget_percent:percent,monthly_cap_cents:cap,updated_at:new Date().toISOString()})
      .eq("id",1).select("budget_percent,monthly_cap_cents,updated_at").single();
    if(error || !data) return respond({error:"Reward budget settings could not be saved."},500);
    await adminClient.from("audit_logs").insert({admin_user_id:user.id,action:"reward_budget_updated",details:{budget_percent:percent,monthly_cap_cents:cap}});
    return respond({success:true,budget:data});
  }

  if (action === "save_reward_campaign") {
    const campaignId = typeof body.campaign_id === "string" ? body.campaign_id.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const threshold = body.min_offer_value_cents;
    const rewardCoins = body.reward_coins;
    const maxBudget = body.max_budget_cents;
    const enabled = body.enabled;
    if ((campaignId && !UUID_RE.test(campaignId)) || name.length < 3 || name.length > 100 ||
        typeof threshold !== "number" || !Number.isSafeInteger(threshold) || threshold < 1 || threshold > 100000000 ||
        typeof rewardCoins !== "number" || !Number.isSafeInteger(rewardCoins) || rewardCoins < 1 || rewardCoins > 1000000 ||
        !(maxBudget === null || (typeof maxBudget === "number" && Number.isSafeInteger(maxBudget) && maxBudget >= 0 && maxBudget <= 1000000000)) ||
        typeof enabled !== "boolean") {
      return respond({error:"Check the campaign name, offer threshold, bonus coins, optional monthly budget and enabled status."},400);
    }
    const values = {name,campaign_type:"offer_threshold",min_offer_value_cents:threshold,reward_coins:rewardCoins,max_budget_cents:maxBudget,enabled,updated_at:new Date().toISOString()};
    const query = campaignId
      ? adminClient.from("reward_campaigns").update(values).eq("id",campaignId)
      : adminClient.from("reward_campaigns").insert(values);
    const {data,error} = await query.select("id,name,campaign_type,min_offer_value_cents,reward_coins,max_budget_cents,enabled,created_at,updated_at").single();
    if(error || !data) {
      console.error("Reward campaign save failed",error?.message);
      return respond({error:error?.code === "23505" ? "A matching campaign already exists." : "Reward campaign could not be saved."},409);
    }
    await adminClient.from("audit_logs").insert({admin_user_id:user.id,action:campaignId?"reward_campaign_updated":"reward_campaign_created",details:{campaign_id:data.id,name,threshold_cents:threshold,reward_coins:rewardCoins,enabled}});
    return respond({success:true,campaign:data});
  }

  if (action === "get_site_settings") {
    const { data, error } = await adminClient.from("site_presentation_settings")
      .select("announcement_text, announcement_color, announcement_active, ticker_speed_ms, live_activity_enabled, announcement_background_color, announcement_text_color, announcement_font_size_px, announcement_font_weight, announcement_font_family, announcement_height_px, announcement_speed_ms, announcement_border_color, announcement_border_radius_px, updated_at")
      .eq("id", 1).maybeSingle();
    if (error || !data) return respond({ error: "Site presentation settings could not be loaded." }, 503);
    return respond({ settings: data });
  }

  if (action === "update_site_settings") {
    const announcementText = typeof body.announcement_text === "string" ? body.announcement_text.trim() : "";
    const announcementColor = typeof body.announcement_color === "string" ? body.announcement_color : "#16a34a";
    const announcementActive = body.announcement_active;
    const tickerSpeed = body.ticker_speed_ms;
    const liveActivityEnabled = body.live_activity_enabled;
    const backgroundColor = body.announcement_background_color;
    const textColor = body.announcement_text_color;
    const fontSize = body.announcement_font_size_px;
    const fontWeight = body.announcement_font_weight;
    const fontFamily = body.announcement_font_family;
    const height = body.announcement_height_px;
    const speed = body.announcement_speed_ms;
    const borderColor = body.announcement_border_color;
    const radius = body.announcement_border_radius_px;
    const validColor = (value: unknown) => value === "transparent" || (typeof value === "string" && /^#[0-9A-Fa-f]{6}$/.test(value));
    const validInt = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
    if (announcementText.length > 240 || !/^#[0-9A-Fa-f]{6}$/.test(announcementColor) ||
        typeof announcementActive !== "boolean" || !validInt(tickerSpeed, 12000, 300000) ||
        typeof liveActivityEnabled !== "boolean" || !validColor(backgroundColor) || !validColor(textColor) ||
        !validInt(fontSize, 10, 32) || !validInt(fontWeight, 400, 900) ||
        !["inherit","Arial","Georgia","Inter","Outfit","system-ui"].includes(String(fontFamily)) ||
        !validInt(height, 24, 100) || !validInt(speed, 8000, 90000) ||
        !validColor(borderColor) || !validInt(radius, 0, 40)) {
      return respond({ error: "Check the announcement text and styling values. Font size must be 10–32px, height 24–100px, and announcement scroll speed 8–90 seconds; ticker loop duration 12–300 seconds." }, 400);
    }
    const values = { id: 1, announcement_text: announcementText, announcement_color: announcementColor,
      announcement_active: announcementActive, ticker_speed_ms: tickerSpeed, live_activity_enabled: liveActivityEnabled,
      announcement_background_color: backgroundColor, announcement_text_color: textColor,
      announcement_font_size_px: fontSize, announcement_font_weight: fontWeight,
      announcement_font_family: fontFamily, announcement_height_px: height,
      announcement_speed_ms: speed, announcement_border_color: borderColor,
      announcement_border_radius_px: radius, updated_at: new Date().toISOString() };
    const { data, error } = await adminClient.from("site_presentation_settings").upsert(values, { onConflict: "id" })
      .select("announcement_text, announcement_color, announcement_active, ticker_speed_ms, live_activity_enabled, announcement_background_color, announcement_text_color, announcement_font_size_px, announcement_font_weight, announcement_font_family, announcement_height_px, announcement_speed_ms, announcement_border_color, announcement_border_radius_px, updated_at").single();
    if (error || !data) return respond({ error: "Site presentation settings could not be saved." }, 500);
    await adminClient.from("audit_logs").insert({ admin_user_id: user.id, action: "site_presentation_settings_updated",
      details: { announcement_active: announcementActive, announcement_speed_ms: speed, announcement_font_size_px: fontSize, live_activity_enabled: liveActivityEnabled } });
    return respond({ success: true, settings: data });
  }

  if (action === "admin_session_info") {
    return respond({
      current_admin_user_id: user.id,
      current_admin_role: adminRole,
      permissions: rolePermissions[adminRole] || [],
    });
  }

  if (action === "admin_manage_team") {
    const operation = typeof body.operation === "string" ? body.operation.trim() : "";
    const targetId = typeof body.user_id === "string" ? body.user_id.trim() : "";
    const requestedRole = typeof body.role === "string" ? body.role.trim() : "";
    const validRoles = new Set(["owner", "finance_manager", "support_agent", "moderator"]);
    if (!new Set(["add", "update_role", "remove"]).has(operation)) return respond({ error: "Invalid team operation" }, 400);
    if (operation === "add") {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validRoles.has(requestedRole)) {
        return respond({ error: "Enter an existing account email and a valid role." }, 400);
      }
      let targetUser = null;
      for (let page = 1; page <= 20 && !targetUser; page++) {
        const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 100 });
        if (error) return respond({ error: "Could not search existing accounts." }, 503);
        targetUser = (data?.users || []).find((item) => item.email?.toLowerCase() === email) || null;
        if ((data?.users || []).length < 100) break;
      }
      if (!targetUser) return respond({ error: "No registered account found for that email. The person must sign up first." }, 404);
      const { data: inserted, error } = await adminClient.from("admin_users")
        .insert({ user_id: targetUser.id, role: requestedRole }).select("user_id, role, created_at").single();
      if (error) return respond({ error: error.code === "23505" ? "This account is already an administrator." : "Administrator could not be added." }, 409);
      await adminClient.from("audit_logs").insert({ admin_user_id: user.id, action: "admin_added", target_user_id: targetUser.id, details: { role: requestedRole, email } });
      return respond({ success: true, administrator: { ...inserted, email: targetUser.email } });
    }
    if (!UUID_RE.test(targetId)) return respond({ error: "Invalid administrator account." }, 400);
    if (targetId === user.id) return respond({ error: "You cannot change or remove your own Owner access." }, 409);
    const { data: target, error: targetError } = await adminClient.from("admin_users").select("user_id, role").eq("user_id", targetId).maybeSingle();
    if (targetError || !target) return respond({ error: "Administrator not found." }, 404);
    if (operation === "update_role") {
      if (!validRoles.has(requestedRole)) return respond({ error: "Choose a valid role." }, 400);
      if (target.role === "owner" && requestedRole !== "owner") {
        const { count, error } = await adminClient.from("admin_users").select("user_id", { count: "exact", head: true }).eq("role", "owner");
        if (error || (count ?? 0) <= 1) return respond({ error: "The last Owner cannot be demoted." }, 409);
      }
      const { error } = await adminClient.from("admin_users").update({ role: requestedRole }).eq("user_id", targetId);
      if (error) return respond({ error: "Administrator role could not be updated." }, 500);
      await adminClient.from("audit_logs").insert({ admin_user_id: user.id, action: "admin_role_changed", target_user_id: targetId, details: { previous_role: target.role, role: requestedRole } });
      return respond({ success: true });
    }
    if (operation === "remove") {
      if (target.role === "owner") {
        const { count, error } = await adminClient.from("admin_users").select("user_id", { count: "exact", head: true }).eq("role", "owner");
        if (error || (count ?? 0) <= 1) return respond({ error: "The last Owner cannot be removed." }, 409);
      }
      const { error } = await adminClient.from("admin_users").delete().eq("user_id", targetId);
      if (error) {
        const protectedIdentity = error.code === "22023" &&
          String(error.message || "").includes("ordinary username and display name");
        return respond({
          error: protectedIdentity
            ? "Change this account's username and display name to ordinary member names before removing staff access."
            : "Administrator access could not be removed.",
        }, protectedIdentity ? 409 : 500);
      }
      await adminClient.from("audit_logs").insert({ admin_user_id: user.id, action: "admin_removed", target_user_id: targetId, details: { previous_role: target.role } });
      return respond({ success: true });
    }
  }

  if (action === "admin_workspace_data") {
    const [auditR, securityR, notificationsR, adminsR] = await Promise.all([
      adminClient.from("audit_logs")
        .select("id, admin_user_id, action, target_user_id, details, created_at")
        .order("created_at", { ascending: false }).limit(100),
      adminClient.from("security_events")
        .select("id, user_id, event_type, observed_ip, ip_source, country_code, user_agent, vpn_proxy_status, created_at")
        .order("created_at", { ascending: false }).limit(100),
      adminClient.from("user_notifications")
        .select("id, user_id, notification_type, title, body, read_at, created_at")
        .order("created_at", { ascending: false }).limit(100),
      adminClient.from("admin_users").select("user_id, role, created_at").order("created_at", { ascending: true }),
    ]);
    const failed = [auditR, securityR, notificationsR, adminsR].find(r => r.error);
    if (failed) {
      console.error("Admin workspace data query failed", failed.error?.message);
      return respond({ error: "Security, audit and team data could not be loaded" }, 503);
    }
    const admins = await Promise.all((adminsR.data || []).map(async row => {
      const { data } = await adminClient.auth.admin.getUserById(row.user_id);
      return {
        user_id: row.user_id,
        role: row.role || "moderator",
        email: data?.user?.email || null,
        created_at: row.created_at,
        last_sign_in_at: data?.user?.last_sign_in_at || null,
        current_admin: row.user_id === user.id,
      };
    }));
    return respond({
      audit_logs: hasPermission("audit") ? (auditR.data || []) : [],
      security_events: hasPermission("security") ? (securityR.data || []) : [],
      user_notifications: hasPermission("notifications") ? (notificationsR.data || []) : [],
      administrators: hasPermission("team") ? admins : [],
      current_admin_user_id: user.id, current_admin_role: adminRole,
      permissions: rolePermissions[adminRole] || [],
    });
  }

  if (action === "withdrawal_details") {
    const withdrawalId = typeof body.withdrawal_id === "string" ? body.withdrawal_id.trim() : "";
    if (!UUID_RE.test(withdrawalId)) return respond({ error: "Invalid withdrawal_id" }, 400);
    const { data: withdrawal, error: withdrawalError } = await adminClient.from("withdrawals")
      .select("id, user_id, coins, method, destination_encrypted, fee_coins, net_coins, status, created_at")
      .eq("id", withdrawalId).maybeSingle();
    if (withdrawalError || !withdrawal) return respond({ error: "Withdrawal not found" }, 404);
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
    if ([eventsR, ledgerR, securityR].some(r => r.error)) return respond({ error: "Withdrawal review details could not be loaded" }, 503);
    const observedIps = [...new Set((securityR.data || []).map(row => row.observed_ip).filter(Boolean))];
    let sharedIpOtherAccounts: number | null = observedIps.length ? null : 0;
    if (observedIps.length) {
      const { data: sharedRows, error: sharedError } = await adminClient.from("security_events")
        .select("user_id").in("observed_ip", observedIps).not("user_id", "is", null).limit(500);
      if (!sharedError) sharedIpOtherAccounts = new Set((sharedRows || [])
        .map(row => row.user_id).filter(id => id && id !== withdrawal.user_id)).size;
    }
    return respond({
      withdrawal: { id: withdrawal.id, user_id: withdrawal.user_id, coins: withdrawal.coins, method: withdrawal.method, destination, fee_coins: withdrawal.fee_coins, net_coins: withdrawal.net_coins, status: withdrawal.status, created_at: withdrawal.created_at },
      offer_events: eventsR.data || [], ledger_entries: ledgerR.data || [], security_events: securityR.data || [],
      shared_ip_other_accounts: sharedIpOtherAccounts,
    });
  }

  if (action === "dashboard_overview" || action === "list_pending") {
    const results = await Promise.all([
      adminClient.from("withdrawals")
        .select("id, user_id, coins, method, destination_encrypted, fee_coins, net_coins, status, admin_reference, rejection_reason, created_at, paid_at")
        .order("created_at", { ascending: false }).limit(250),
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
        .select("method, fee_coins, enabled, updated_at").eq("method", "LTC").order("method", { ascending: true }),
      adminClient.from("profiles")
        .select("id, display_name, created_at").order("created_at", { ascending: false }).limit(200),
      adminClient.from("profiles").select("id", { count: "exact", head: true }),
      adminClient.from("provider_settings").select("provider, display_name, enabled, public_note, website_url, integration_type, currency, coins_per_unit, user_id_param, transaction_id_param, amount_param, signature_param, status_param, currency_param, integration_config, credentials_encrypted, updated_at").order("display_name", { ascending: true }),
    ]);

    const labels = ["withdrawals", "provider events", "support tickets", "deletion requests", "fee configuration", "profiles", "user count", "provider settings"];
    const failed = results.findIndex((r) => r.error);
    if (failed !== -1) {
      console.error("Admin dashboard query failed", labels[failed], results[failed].error?.message);
      return respond({ error: "Dashboard data could not be loaded", failed_section: labels[failed] }, 503);
    }


    const authUsers = [];
    for (let page = 1; ; page++) {
      const { data: authUsersData, error: authUsersError } = await adminClient.auth.admin.listUsers({ page, perPage: 100 });
      if (authUsersError) {
        console.error("Admin user directory query failed", authUsersError.message);
        return respond({ error: "User directory could not be loaded" }, 503);
      }
      const pageUsers = authUsersData?.users || [];
      authUsers.push(...pageUsers);
      if (pageUsers.length < 100) break;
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

    const users = authUsers.map((authUser) => {
      const profile = profiles.find((p) => p.id === authUser.id);
      return {
        id: authUser.id,
        email: authUser.email || null,
        display_name: profile?.display_name || null,
        created_at: authUser.created_at,
        last_sign_in_at: authUser.last_sign_in_at,
        email_confirmed_at: authUser.email_confirmed_at,
      };
    });


    const pending = withdrawals.filter((w) => w.status === "pending");
    const approved = withdrawals.filter((w) => w.status === "approved");
    const actionableWithdrawals = [...pending, ...approved];
    const pendingWithdrawals = await Promise.all(actionableWithdrawals.map(async (row) => {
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

    if (action === "list_pending") return respond({ withdrawals: pendingWithdrawals });

    const history = withdrawals.map((w) => ({
      id: w.id, user_id: w.user_id, user_name: userLabel(w.user_id),
      coins: w.coins, method: w.method, fee_coins: w.fee_coins, net_coins: w.net_coins,
      status: w.status, admin_reference: w.admin_reference,
      rejection_reason: w.rejection_reason, created_at: w.created_at, paid_at: w.paid_at,
    }));
    const eventsWithNames = events.map((ev) => ({ ...ev, user_name: userLabel(ev.user_id) }));
    const ticketsWithNames = tickets.map((t) => ({ ...t, user_name: userLabel(t.user_id) }));
    const deletionsWithNames = deletions.map((d) => ({ ...d, user_name: userLabel(d.user_id) }));

    let finance = null;
    if (hasPermission("finance")) {
      const { data, error: financeError } = await adminClient.rpc("get_finance_summary", { p_admin_user_id: user.id });
      if (financeError) {
        console.error("Finance summary could not be loaded", financeError.message);
        return respond({ error: "Finance data could not be loaded" }, 503);
      }
      finance = data;
    }
    const isFinance = hasPermission("finance");
    const isSupport = hasPermission("support");
    const isModerator = hasPermission("security");
    const { data: analytics, error: analyticsError } = await adminClient.rpc("get_admin_analytics", { p_admin_user_id: user.id });
    if (analyticsError || !analytics) {
      console.error("Admin analytics could not be loaded", analyticsError?.message);
      return respond({ error: "Admin analytics could not be loaded" }, 503);
    }
    return respond({
      current_admin_role: adminRole, finance,
      users: hasPermission("users") ? users : [],
      stats: {
        total_users: Number(analytics.total_users ?? countR.count ?? 0),
        ...(isFinance ? {
          pending_withdrawals: Number(analytics.pending_withdrawals || 0),
          approved_withdrawals: Number(analytics.approved_withdrawals || 0),
          paid_withdrawals: Number(analytics.paid_withdrawals || 0),
        } : {}),
        total_completions: Number(analytics.total_completions || 0),
        total_credited_coins: Number(analytics.total_credited_coins || 0),
        last_30_days_completions: Number(analytics.last_30_days_completions || 0),
        last_30_days_credited_coins: Number(analytics.last_30_days_credited_coins || 0),
      },
      analytics: { daily_activity: Array.isArray(analytics.daily_activity) ? analytics.daily_activity : [] },
      pending_withdrawals: isFinance ? pendingWithdrawals : [],
      all_withdrawals: isFinance ? history : [],
      provider_events: (isModerator || isFinance) ? eventsWithNames : [],
      support_tickets: isSupport ? ticketsWithNames : [],
      deletion_requests: hasPermission("team") ? deletionsWithNames : [],
      fee_config: isFinance ? fees : [], providers: isFinance ? providers.map(p => ({ ...p, has_credentials: !!p.credentials_encrypted, credentials_encrypted: undefined, postback_url: p.provider === "ayetstudios" ? `${supabaseUrl}/functions/v1/earntaka-ayetstudios-postback` : `${supabaseUrl}/functions/v1/earntaka-provider-postback/${p.provider}` })) : [],
    });
  }

  if (action === "approve" || action === "reject" || action === "mark_paid") {
    const withdrawalId = typeof body.withdrawal_id === "string" ? body.withdrawal_id.trim() : "";
    if (!UUID_RE.test(withdrawalId)) return respond({ error: "Invalid withdrawal_id" }, 400);

    const rpcName = action === "approve" ? "approve_withdrawal"
      : action === "reject" ? "reject_withdrawal" : "mark_withdrawal_paid";
    const args = action === "approve"
      ? { p_withdrawal_id: withdrawalId, p_admin_user_id: user.id }
      : action === "reject"
        ? { p_withdrawal_id: withdrawalId, p_admin_user_id: user.id,
            p_reason: typeof body.reason === "string" ? body.reason.trim() : "" }
        : { p_withdrawal_id: withdrawalId, p_admin_user_id: user.id,
            p_payment_reference: typeof body.payment_reference === "string" ? body.payment_reference.trim() : "" };

    if (action === "reject" && (String(args.p_reason).length < 3 || String(args.p_reason).length > 500)) {
      return respond({ error: "A valid rejection reason is required" }, 400);
    }
    if (action === "mark_paid" && (String(args.p_payment_reference).length < 3 || String(args.p_payment_reference).length > 200)) {
      return respond({ error: "A valid payment reference is required" }, 400);
    }
    const { data, error } = await adminClient.rpc(rpcName, args);
    if (error) {
      console.error("Withdrawal action failed", action, error.message);
      if (action === "approve" && /Insufficient available cleared funds/i.test(error.message || "")) {
        return respond({ error: "Insufficient available cleared funds. Record a verified provider payment before approving this withdrawal." }, 409);
      }
      if (action === "mark_paid" && /must be approved/i.test(error.message || "")) {
        return respond({ error: "Approve the withdrawal and reserve cleared funds before recording its LTC payment." }, 409);
      }
      if (action === "mark_paid" && /finance_user_payout_txid_unique|duplicate key/i.test(error.message || "")) {
        return respond({ error: "This Litecoin transaction ID is already recorded for another payout." }, 409);
      }
      return respond({ error: "Withdrawal could not be processed; verify its current status and cleared funds" }, 409);
    }
    return respond(data);
  }

  if (action === "reply_ticket") {
    const ticketId = typeof body.ticket_id === "string" ? body.ticket_id.trim() : "";
    const reply = typeof body.admin_reply === "string" ? body.admin_reply.trim() : "";
    const status = typeof body.status === "string" ? body.status.trim() : "resolved";
    if (!UUID_RE.test(ticketId) || reply.length < 1 || reply.length > 4000 || !TICKET_STATUSES.has(status)) {
      return respond({ error: "Invalid ticket ID, reply, or status" }, 400);
    }
    const { data, error } = await adminClient.from("support_tickets")
      .update({ admin_reply: reply, status, updated_at: new Date().toISOString() })
      .eq("id", ticketId).select("id").maybeSingle();
    if (error) {
      console.error("Ticket update failed", error.message);
      return respond({ error: "Ticket could not be updated" }, 500);
    }
    if (!data) return respond({ error: "Ticket not found" }, 404);
    return respond({ success: true });
  }

  if (action === "record_finance_transaction") {
    const transactionType = typeof body.transaction_type === "string" ? body.transaction_type.trim() : "";
    const provider = typeof body.provider === "string" ? body.provider.trim() : "";
    const amountCents = body.amount_cents;
    const providerReference = typeof body.provider_reference === "string" ? body.provider_reference.trim() : "";
    const paymentMethod = typeof body.payment_method === "string" ? body.payment_method.trim() : "";
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    if (!new Set(["provider_accrual", "provider_payment"]).has(transactionType) ||
        !provider || provider.length > 40 ||
        typeof amountCents !== "number" || !Number.isSafeInteger(amountCents) ||
        amountCents < 1 || amountCents > 1000000000 ||
        providerReference.length < 2 || providerReference.length > 200 || notes.length > 500 ||
        (transactionType === "provider_payment" && (paymentMethod.length < 2 || paymentMethod.length > 60)) ||
        (transactionType === "provider_accrual" && paymentMethod.length > 0)) {
      return respond({ error: "Invalid finance transaction details" }, 400);
    }
    const { data, error } = await adminClient.from("finance_transactions").insert({
      transaction_type: transactionType, provider, amount_cents: amountCents,
      provider_reference: providerReference, payment_method: paymentMethod || null,
      notes: notes || null, recorded_by: user.id,
    }).select("id").single();
    if (error) {
      if (error.code === "23505") return respond({ error: "That provider reference has already been recorded for this transaction type." }, 409);
      console.error("Finance transaction insert failed", error.message);
      return respond({ error: "Finance transaction could not be recorded" }, 500);
    }
    await adminClient.from("audit_logs").insert({
      admin_user_id: user.id, action: transactionType === "provider_payment" ? "provider_payment_recorded" : "provider_revenue_accrued",
      details: { finance_transaction_id: data.id, provider, amount_cents: amountCents, provider_reference: providerReference, payment_method: paymentMethod || null },
    });
    return respond({ success: true, transaction_id: data.id });
  }

  if (action === "update_provider_setting") {
    const operation = typeof body.operation === "string" ? body.operation : "update";
    const provider = typeof body.provider === "string" ? body.provider.trim().toLowerCase() : "";
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(provider)) return respond({ error: "Provider ID must be 2–40 lowercase letters, numbers, underscores or hyphens." }, 400);
    if (operation === "delete") {
      const { error } = await adminClient.from("provider_settings").delete().eq("provider", provider);
      if (error) return respond({ error: "Provider could not be removed. Check whether it is referenced by a financial record." }, 409);
      await adminClient.from("audit_logs").insert({ admin_user_id:user.id, action:"offerwall_provider_removed", details:{provider} });
      return respond({ success:true });
    }
    if (operation === "toggle") {
      if (typeof body.enabled !== "boolean") return respond({ error:"Invalid provider status." },400);
      if (body.enabled === true) {
        const {data:current,error:currentError}=await adminClient.from("provider_settings")
          .select("integration_type,currency,integration_config,credentials_encrypted")
          .eq("provider",provider).maybeSingle();
        if(currentError||!current) return respond({error:"Provider was not found."},404);
        const config = current.integration_config || {};
        const isAyet = provider === "ayetstudios";
        const isTimewall = provider === "timewall";
        const offerwallTemplate = typeof config.offerwall_url_template === "string" ? config.offerwall_url_template : "";
        let validAyetTemplate = false;
        let validTimewallTemplate = false;
        if (isTimewall) {
          try {
            const templateUrl = new URL(offerwallTemplate);
            validTimewallTemplate = templateUrl.protocol === "https:" &&
              templateUrl.hostname === "timewall.io" &&
              templateUrl.searchParams.get("oid") === "{publisher_id}" &&
              templateUrl.searchParams.get("uid") === "{user_id}";
          } catch { /* Invalid TimeWall direct link template. */ }
        }
        if (isAyet) {
          try {
            const templateUrl = new URL(offerwallTemplate);
            validAyetTemplate = templateUrl.protocol === "https:" &&
              templateUrl.searchParams.get("externalIdentifier") === "{user_id}";
          } catch { /* Invalid or incomplete ayeT offerwall URL. */ }
        }
        if (current.integration_type !== "postback" || String(current.currency).toUpperCase() !== "USD" || config.adapter_ready !== true ||
            !current.credentials_encrypted ||
            (isTimewall
              ? config.signature_algorithm !== "sha256_concat" || config.approval_status !== "approved" || !validTimewallTemplate || !config.publisher_id
              : (config.signature_algorithm !== "hmac_sha256" ||
                (isAyet
                  ? config.signature_header !== "X-Ayetstudios-Security-Hash" || !validAyetTemplate
                  : (!config.signature_header || !offerwallTemplate.includes("{user_id}")))))) {
          return respond({error: isTimewall
            ? "TimeWall requires Approved placement status, its exact placement ID, the TimeWall direct-link template, SHA-256 hash adapter and saved Postback Hash secret."
            : isAyet
              ? "ayeT needs its exact security-hash header, externalIdentifier={user_id} offerwall URL and encrypted Publisher API Key before it can be enabled."
              : "This provider needs a supported HMAC-SHA256 postback configuration and a signing secret before it can be enabled."},409);
        }
        try {
          const savedCredentials = await decryptProviderSecret(current.credentials_encrypted,encryptionKey);
          const parsed = JSON.parse(savedCredentials);
          const signingCredential = isAyet ? parsed.publisher_api_key : parsed.postback_secret;
          if (typeof signingCredential !== "string" || signingCredential.length < 16) {
            return respond({error: isAyet
              ? "Add the ayeT Publisher API Key in the API key field before enabling this provider."
              : isTimewall
                ? "Add the TimeWall Postback Hash secret in the postback signing secret field before enabling this provider."
                : "Add a postback signing secret of at least 16 characters before enabling this provider."},409);
          }
        } catch {
          return respond({error:"Saved provider credentials could not be verified. Re-enter the provider credential."},409);
        }
      }
      const { data,error } = await adminClient.from("provider_settings").update({enabled:body.enabled,updated_at:new Date().toISOString()}).eq("provider",provider).select("provider,enabled").maybeSingle();
      if(error||!data) return respond({error:"Provider status could not be changed."},500);
      await adminClient.from("audit_logs").insert({admin_user_id:user.id,action:"offerwall_provider_status_changed",details:{provider,enabled:body.enabled}});
      return respond({success:true,provider:data});
    }
    const displayName = typeof body.display_name === "string" ? body.display_name.trim() : "";
    const websiteUrl = typeof body.website_url === "string" ? body.website_url.trim() : "";
    const integrationType = typeof body.integration_type === "string" ? body.integration_type : "postback";
    const currency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "USD";
    const coinsPerUnit = body.coins_per_unit;
    const publicNote = typeof body.public_note === "string" ? body.public_note.trim() : "";
    const validParam = (v: unknown) => typeof v === "string" && /^[a-zA-Z0-9_.-]{1,80}$/.test(v);
    if (displayName.length < 1 || displayName.length > 80 || publicNote.length > 1000 ||
        (websiteUrl && (!/^https:\/\//i.test(websiteUrl) || websiteUrl.length > 300)) ||
        !new Set(["postback","manual","api"]).has(integrationType) ||
        !/^[A-Z0-9_-]{3,12}$/.test(currency) || currency !== "USD" || typeof coinsPerUnit !== "number" ||
        !Number.isFinite(coinsPerUnit) || coinsPerUnit <= 0 || coinsPerUnit >= 100 ||
        !validParam(body.user_id_param) || !validParam(body.transaction_id_param) ||
        !validParam(body.amount_param) || !validParam(body.signature_param) || !validParam(body.status_param) || (body.currency_param && !validParam(body.currency_param))) {
      return respond({ error:"Check the provider name, website, currency, conversion rate and callback parameter fields." },400);
    }
    const credentials = body.credentials && typeof body.credentials === "object" ? body.credentials as Record<string,unknown> : null;
    const rawConfig = body.integration_config && typeof body.integration_config === "object" ? body.integration_config as Record<string,unknown> : {};
    let mergedCredentials: Record<string,string> = {};
    if (operation === "update") {
      const {data: existing,error: existingError} = await adminClient.from("provider_settings")
        .select("credentials_encrypted").eq("provider",provider).maybeSingle();
      if (existingError) return respond({error:"Saved provider configuration could not be loaded."},503);
      if (existing?.credentials_encrypted) {
        try { mergedCredentials = JSON.parse(await decryptProviderSecret(existing.credentials_encrypted,encryptionKey)); }
        catch { return respond({error:"Saved provider credentials could not be decrypted; no changes were made."},500); }
      }
    }
    if (credentials) {
      if (Object.values(credentials).some(v => typeof v === "string" && v.length > 2000)) return respond({error:"Provider credential is too long."},400);
      for (const [key,value] of Object.entries(credentials)) {
        if (["api_key","api_secret","postback_secret","publisher_api_key"].includes(key) && typeof value === "string" && value.length) {
          mergedCredentials[key] = value;
          // The existing admin API-key field is the ayeT Publisher API Key for this provider.
          if (provider === "ayetstudios" && key === "api_key") mergedCredentials.publisher_api_key = value;
        }
      }
    }
    let credentialsEncrypted: string | undefined;
    if (credentials && Object.values(credentials).some(v => typeof v === "string" && v.length)) {
      try { credentialsEncrypted = await encryptProviderSecret(JSON.stringify(mergedCredentials),encryptionKey); }
      catch { return respond({error:"Provider credentials could not be encrypted."},500); }
    }
    const isTimewallProvider = provider === "timewall";
    if (isTimewallProvider
      ? String(rawConfig.signature_algorithm || "") !== "sha256_concat"
      : String(rawConfig.signature_algorithm || "hmac_sha256") !== "hmac_sha256") {
      return respond({ error: isTimewallProvider
        ? "TimeWall requires its SHA-256 userID + exact revenue text + Postback Hash secret adapter."
        : "Only HMAC-SHA256 signed callbacks are supported by this adapter." }, 400);
    }
    const signatureAlgorithm = isTimewallProvider ? "sha256_concat" : "hmac_sha256";
    if (Array.isArray(rawConfig.allowed_ips) && rawConfig.allowed_ips.length > 0) {
      return respond({ error: "IP allowlists are disabled because direct Edge Function requests do not provide a trusted client-IP header. HMAC verification remains mandatory." }, 400);
    }
    const signatureHeader = typeof rawConfig.signature_header === "string" ? rawConfig.signature_header.trim().slice(0,80) : "";
    const successValue = typeof rawConfig.success_value === "string" ? rawConfig.success_value.slice(0,40) : "1";
    const reversalValue = typeof rawConfig.reversal_value === "string" ? rawConfig.reversal_value.slice(0,40) : "-1";
    const minimumReward = typeof rawConfig.minimum_reward === "number" ? rawConfig.minimum_reward : 0;
    const maximumReward = typeof rawConfig.maximum_reward === "number" ? rawConfig.maximum_reward : 0;
    if ((signatureHeader && !/^[A-Za-z0-9-]{1,80}$/.test(signatureHeader)) ||
        !successValue || !reversalValue || successValue === reversalValue ||
        !Number.isFinite(minimumReward) || minimumReward < 0 ||
        !Number.isFinite(maximumReward) || maximumReward < 0 ||
        (maximumReward > 0 && minimumReward > maximumReward)) {
      return respond({error:"Check the signature header, distinct status values and reward limits."},400);
    }
    const offerwallUrlTemplate = typeof rawConfig.offerwall_url_template === "string" &&
      /^https:\/\//i.test(rawConfig.offerwall_url_template) ? rawConfig.offerwall_url_template.slice(0,1000) : "";
    const isAyetProvider = provider === "ayetstudios";
    if (isTimewallProvider && (
      coinsPerUnit !== 80 ||
      body.user_id_param !== "user" ||
      body.transaction_id_param !== "txid" ||
      body.amount_param !== "amount" ||
      body.signature_param !== "hash" ||
      body.status_param !== "type" ||
      successValue !== "credit" ||
      reversalValue !== "chargeback" ||
      signatureHeader !== ""
    )) {
      return respond({ error: "TimeWall mappings are fixed: 80 coins per USD, user/txid/amount/hash/type query fields, credit/chargeback event values, and no signature header." }, 400);
    }
    let validAyetOfferwallTemplate = false;
    let validTimewallOfferwallTemplate = false;
    if (isTimewallProvider) {
      try {
        const templateUrl = new URL(offerwallUrlTemplate);
        validTimewallOfferwallTemplate = templateUrl.protocol === "https:" &&
          templateUrl.hostname === "timewall.io" &&
          templateUrl.searchParams.get("oid") === "{publisher_id}" &&
          templateUrl.searchParams.get("uid") === "{user_id}";
      } catch { /* TimeWall stays unready until its exact direct-link template is saved. */ }
    }
    if (isAyetProvider) {
      try {
        const templateUrl = new URL(offerwallUrlTemplate);
        validAyetOfferwallTemplate = templateUrl.protocol === "https:" &&
          templateUrl.searchParams.get("externalIdentifier") === "{user_id}";
      } catch { /* Keep the adapter unready until a valid HTTPS offerwall URL is supplied. */ }
    }
    const hasSigningCredential = isAyetProvider
      ? typeof mergedCredentials.publisher_api_key === "string" && mergedCredentials.publisher_api_key.length >= 16
      : typeof mergedCredentials.postback_secret === "string" && mergedCredentials.postback_secret.length >= 16;
    const adapterReady = integrationType === "postback" && currency === "USD" &&
      (isTimewallProvider
        ? signatureAlgorithm === "sha256_concat" && validTimewallOfferwallTemplate &&
          typeof rawConfig.publisher_id === "string" && rawConfig.publisher_id.trim().length > 0 && hasSigningCredential
        : signatureAlgorithm === "hmac_sha256" &&
          (isAyetProvider
            ? signatureHeader === "X-Ayetstudios-Security-Hash" && validAyetOfferwallTemplate
            : !!signatureHeader && offerwallUrlTemplate.includes("{user_id}")) &&
          hasSigningCredential);
    const values: Record<string,unknown> = {
      provider,display_name:displayName,website_url:websiteUrl || null,integration_type:integrationType,
      currency,coins_per_unit:coinsPerUnit,user_id_param:body.user_id_param,
      transaction_id_param:body.transaction_id_param,amount_param:body.amount_param,
      signature_param:body.signature_param,status_param:body.status_param,currency_param:typeof body.currency_param==="string"?body.currency_param:"",public_note:publicNote,
      integration_config: {
        publisher_id: typeof rawConfig.publisher_id === "string" ? rawConfig.publisher_id.slice(0,160) : "",
        api_base_url: typeof rawConfig.api_base_url === "string" && /^https:\/\//i.test(rawConfig.api_base_url) ? rawConfig.api_base_url.slice(0,300) : "",
        offerwall_url_template: offerwallUrlTemplate,
        signature_algorithm: signatureAlgorithm,
        signature_header: signatureHeader,
        success_value: successValue,
        reversal_value: reversalValue,
        approval_status: isTimewallProvider && ["pending_approval","approved","rejected"].includes(String(rawConfig.approval_status))
          ? String(rawConfig.approval_status) : (isTimewallProvider ? "pending_approval" : undefined),
        revenue_param: isTimewallProvider ? "revenue" : undefined,
        original_txid_param: isTimewallProvider ? "original_txid" : undefined,
        minimum_reward: minimumReward,
        maximum_reward: maximumReward,
        allowed_ips: Array.isArray(rawConfig.allowed_ips) ? rawConfig.allowed_ips.filter((v): v is string => typeof v === "string" && v.length <= 64).slice(0,50) : [],
        adapter_ready: adapterReady
      },
      enabled:false,updated_at:new Date().toISOString()
    };
    if (credentialsEncrypted) values.credentials_encrypted = credentialsEncrypted;
    if (operation === "create") {
      const {data,error}=await adminClient.from("provider_settings").insert(values).select("provider,display_name,enabled").single();
      if(error) return respond({error:error.code==="23505"?"That provider ID already exists.":"Provider could not be added."},409);
      await adminClient.from("audit_logs").insert({admin_user_id:user.id,action:"offerwall_provider_created",details:{provider,integration_type:integrationType}});
      return respond({success:true,provider:data});
    }
    if (operation !== "update") return respond({error:"Invalid provider operation."},400);
    // Provider-specific configuration changes always pause TimeWall pending a fresh approval and callback test.
    if (provider === "ayetstudios" || provider === "timewall") values.enabled = false;
    else delete values.enabled;
    const {data,error}=await adminClient.from("provider_settings").update(values).eq("provider",provider).select("provider,display_name,enabled").maybeSingle();
    if(error||!data) return respond({error:"Provider configuration could not be saved."},500);
    await adminClient.from("audit_logs").insert({admin_user_id:user.id,action:"offerwall_provider_updated",details:{provider,integration_type:integrationType,credentials_updated:!!credentialsEncrypted}});
    return respond({success:true,provider:data});
  }

  if (action === "delete_account") {
    const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
    if (!UUID_RE.test(requestId)) return respond({ error: "Invalid deletion request ID" }, 400);
    const { data: deletion, error: deletionError } = await adminClient.from("account_deletion_requests")
      .select("id, user_id, reason, status").eq("id", requestId).maybeSingle();
    if (deletionError || !deletion) return respond({ error: "Deletion request not found" }, 404);
    if (deletion.status !== "pending") return respond({ error: "This deletion request is no longer pending" }, 409);
    if (deletion.user_id === user.id) return respond({ error: "Administrators cannot delete their own account from this queue" }, 403);
    const { data: targetAdmin, error: targetAdminError } = await adminClient.from("admin_users")
      .select("user_id").eq("user_id", deletion.user_id).maybeSingle();
    if (targetAdminError) return respond({ error: "Could not verify target account permissions" }, 500);
    if (targetAdmin) return respond({ error: "An administrator account cannot be deleted from user requests" }, 403);
    const { data: pendingRows, error: pendingError } = await adminClient.from("withdrawals")
      .select("id").eq("user_id", deletion.user_id).in("status", ["pending", "approved"]).limit(1);
    if (pendingError) return respond({ error: "Could not verify outstanding payouts" }, 500);
    if (pendingRows?.length) return respond({ error: "Resolve the user's pending withdrawal before deleting the account" }, 409);
    const targetUserId = deletion.user_id;
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(targetUserId);
    if (deleteError) {
      console.error("Account deletion failed", deleteError.message);
      return respond({ error: "Account could not be deleted" }, 409);
    }
    const { error: auditError } = await adminClient.from("audit_logs").insert({
      admin_user_id: user.id, action: "delete_user_account", target_user_id: null,
      details: { target_user_id: targetUserId, deletion_request_id: requestId, reason: deletion.reason || null, financial_history_anonymized: true },
    });
    if (auditError) console.error("Account deleted but audit log write failed", auditError.message);
    return respond({ success: true, audit_logged: !auditError });
  }

  if (action === "update_fee_config") {
    const method = typeof body.method === "string" ? body.method.trim() : "";
    const feeCoins = body.fee_coins;
    const enabled = body.enabled;
    if (!WITHDRAWAL_METHODS.has(method) || enabled !== true || typeof feeCoins !== "number" ||
        !Number.isSafeInteger(feeCoins) || feeCoins < 0 || feeCoins > 10000000 ||
        typeof enabled !== "boolean") {
      return respond({ error: "Invalid withdrawal method, fee, or enabled flag" }, 400);
    }
    const { data, error } = await adminClient.from("withdrawal_fee_config")
      .update({ fee_coins: feeCoins, enabled, updated_at: new Date().toISOString() })
      .eq("method", method).select("method, fee_coins, enabled").maybeSingle();
    if (error) {
      console.error("Fee configuration update failed", error.message);
      return respond({ error: "Fee configuration could not be updated" }, 500);
    }
    if (!data) return respond({ error: "Withdrawal method configuration not found" }, 404);
    return respond({ success: true, fee_config: data });
  }

  return respond({ error: "Invalid action" }, 400);
});