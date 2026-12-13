import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ALLOWED_ORIGIN = "https://earntaka.pages.dev";
const headers = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "apikey, x-client-info",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "public, max-age=30",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
}
function fallbackLabel(value: string) {
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("Origin");
  if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed" }, 403);
  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return json({ error: "Service unavailable" }, 503);
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const activitySince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [settings, events, pendingPayouts, payouts, signups, emailRewards] = await Promise.all([
    db.from("site_presentation_settings").select("announcement_text, announcement_color, announcement_active, ticker_speed_ms, live_activity_enabled, announcement_background_color, announcement_text_color, announcement_font_size_px, announcement_font_weight, announcement_font_family, announcement_height_px, announcement_speed_ms, announcement_border_color, announcement_border_radius_px").eq("id", 1).maybeSingle(),
    db.from("provider_events").select("provider, user_id, coins, created_at")
      .eq("status", "credited").gt("coins", 0).not("user_id", "is", null)
      .gte("created_at", activitySince).order("created_at", { ascending: false }).limit(10),
    db.from("withdrawals").select("user_id, method, net_coins, created_at")
      .eq("status", "pending").eq("method", "LTC").gt("net_coins", 0).not("user_id", "is", null)
      .gte("created_at", activitySince).order("created_at", { ascending: false }).limit(6),
    db.from("withdrawals").select("user_id, method, net_coins, paid_at")
      .eq("status", "paid").eq("method", "LTC").not("paid_at", "is", null).gt("net_coins", 0).not("user_id", "is", null)
      .gte("paid_at", activitySince).order("paid_at", { ascending: false }).limit(6),
    db.from("profiles").select("id, display_name, country_code, created_at")
      .gte("created_at", activitySince).order("created_at", { ascending: false }).limit(8),
    db.from("ledger").select("user_id, coins, entry_type, description, created_at")
      .gt("coins", 0).not("user_id", "is", null).gte("created_at", activitySince)
      .or("entry_type.ilike.%email%,description.ilike.%email%")
      .order("created_at", { ascending: false }).limit(8),
  ]);
  if (settings.error || events.error || pendingPayouts.error || payouts.error || signups.error || emailRewards.error) {
    console.error("Live activity query failed");
    return json({ error: "Activity temporarily unavailable" }, 503);
  }

  const userIds = [...new Set([
    ...(events.data || []).map((event) => event.user_id).filter(Boolean),
    ...(pendingPayouts.data || []).map((payout) => payout.user_id).filter(Boolean),
    ...(payouts.data || []).map((payout) => payout.user_id).filter(Boolean),
    ...(emailRewards.data || []).map((reward) => reward.user_id).filter(Boolean),
    ...(signups.data || []).map((profile) => profile.id).filter(Boolean),
  ])];
  const providerIds = [...new Set((events.data || []).map((event) => event.provider).filter(Boolean))];
  const names = new Map<string, string>();
  const countries = new Map<string, string>();
  for (const profile of signups.data || []) {
    names.set(profile.id, (profile.display_name || "").trim().slice(0, 30) || "EarnTaka member");
    if (typeof profile.country_code === "string" && /^[A-Z]{2}$/.test(profile.country_code)) countries.set(profile.id, profile.country_code);
  }
  if (userIds.length) {
    const { data, error } = await db.from("profiles").select("id, display_name, country_code").in("id", userIds);
    if (error) {
      console.error("Live activity profile lookup failed");
      return json({ error: "Activity temporarily unavailable" }, 503);
    }
    for (const profile of data || []) {
      names.set(profile.id, (profile.display_name || "").trim().slice(0, 30) || "EarnTaka member");
      if (typeof profile.country_code === "string" && /^[A-Z]{2}$/.test(profile.country_code)) countries.set(profile.id, profile.country_code);
    }
  }
  const providerNames = new Map<string, string>();
  if (providerIds.length) {
    const { data, error } = await db.from("provider_settings").select("provider, display_name").in("provider", providerIds);
    if (error) {
      console.error("Live activity provider lookup failed");
      return json({ error: "Activity temporarily unavailable" }, 503);
    }
    for (const provider of data || []) {
      providerNames.set(provider.provider, (provider.display_name || "").trim().slice(0, 80) || fallbackLabel(provider.provider));
    }
  }

  const items: Array<{ type: string; name: string; country_code: string | null; label: string; amount: string; created_at: string }> = [];
  for (const profile of signups.data || []) {
    items.push({
      type: "signup",
      name: names.get(profile.id) || "EarnTaka member",
      country_code: countries.get(profile.id) || null,
      label: "New Account",
      amount: "—",
      created_at: profile.created_at,
    });
  }
  for (const event of events.data || []) {
    const name = event.user_id ? names.get(event.user_id) || "EarnTaka member" : "EarnTaka member";
    const provider = providerNames.get(event.provider) || fallbackLabel(event.provider);
    items.push({
      type: "offer",
      name,
      country_code: event.user_id ? countries.get(event.user_id) || null : null,
      label: provider,
      amount: String(Number(event.coins) || 0),
      created_at: event.created_at,
    });
  }
  for (const reward of emailRewards.data || []) {
    const description = String(reward.entry_type || "") + " " + String(reward.description || "");
    if (!/email/i.test(description)) continue;
    items.push({
      type: "email_verification",
      name: names.get(reward.user_id) || "EarnTaka member",
      country_code: countries.get(reward.user_id) || null,
      label: "Email Verify",
      amount: String(Number(reward.coins) || 0),
      created_at: reward.created_at,
    });
  }
  for (const payout of pendingPayouts.data || []) {
    items.push({
      type: "withdrawal_pending",
      name: names.get(payout.user_id) || "EarnTaka member",
      country_code: countries.get(payout.user_id) || null,
      label: "Cashout Requested · LTC",
      amount: (Number(payout.net_coins) / 100).toFixed(2),
      created_at: payout.created_at,
    });
  }
  for (const payout of payouts.data || []) {
    const name = payout.user_id ? names.get(payout.user_id) || "EarnTaka member" : "EarnTaka member";
    items.push({
      type: "withdrawal",
      name,
      country_code: payout.user_id ? countries.get(payout.user_id) || null : null,
      label: "Cashout Paid · LTC",
      amount: (Number(payout.net_coins) / 100).toFixed(2),
      created_at: payout.paid_at,
    });
  }
  items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return json({
    items: items.slice(0, 16),
    settings: settings.data || {
      announcement_text: "", announcement_color: "#16a34a", announcement_active: false,
      ticker_speed_ms: 28000, live_activity_enabled: true, announcement_background_color: "transparent",
      announcement_text_color: "#f0fdf4", announcement_font_size_px: 14, announcement_font_weight: 700,
      announcement_font_family: "inherit", announcement_height_px: 42, announcement_speed_ms: 28000,
      announcement_border_color: "transparent", announcement_border_radius_px: 0,
    },
  });
});
