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
  // Public activity is limited to verified rewards and actually paid withdrawals from the last 24 hours.
  const activitySince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [settings, events, payouts] = await Promise.all([
    db.from("site_presentation_settings").select("announcement_text, announcement_color, announcement_active, ticker_speed_ms, live_activity_enabled").eq("id", 1).maybeSingle(),
    db.from("provider_events").select("provider, user_id, coins, created_at")
      .eq("status", "credited").gt("coins", 0).not("user_id", "is", null)
      .gte("created_at", activitySince).order("created_at", { ascending: false }).limit(10),
    db.from("withdrawals").select("user_id, method, net_coins, paid_at")
      .eq("status", "paid").not("paid_at", "is", null).gt("net_coins", 0).not("user_id", "is", null)
      .gte("paid_at", activitySince).order("paid_at", { ascending: false }).limit(6),
  ]);
  if (settings.error || events.error || payouts.error) {
    console.error("Live activity query failed");
    return json({ error: "Activity temporarily unavailable" }, 503);
  }

  const userIds = [...new Set([
    ...(events.data || []).map((event) => event.user_id).filter(Boolean),
    ...(payouts.data || []).map((payout) => payout.user_id).filter(Boolean),
  ])];
  const providerIds = [...new Set((events.data || []).map((event) => event.provider).filter(Boolean))];
  let profileRows: Array<{ id: string; display_name: string | null }> = [];
  let providerRows: Array<{ provider: string; display_name: string | null }> = [];
  if (userIds.length) {
    const { data, error } = await db.from("profiles").select("id, display_name").in("id", userIds);
    if (error) {
      console.error("Live activity profile lookup failed");
      return json({ error: "Activity temporarily unavailable" }, 503);
    }
    profileRows = data || [];
  }
  if (providerIds.length) {
    const { data, error } = await db.from("provider_settings").select("provider, display_name").in("provider", providerIds);
    if (error) {
      console.error("Live activity provider lookup failed");
      return json({ error: "Activity temporarily unavailable" }, 503);
    }
    providerRows = data || [];
  }
  const names = new Map<string, string>();
  for (const profile of profileRows) {
    names.set(profile.id, (profile.display_name || "").trim().slice(0, 30) || "EarnTaka member");
  }
  const providerNames = new Map<string, string>();
  for (const provider of providerRows) {
    providerNames.set(provider.provider, (provider.display_name || "").trim().slice(0, 80) || fallbackLabel(provider.provider));
  }

  const items: Array<{ type: string; icon: string; text: string; created_at: string }> = [];
  for (const event of events.data || []) {
    const name = event.user_id ? names.get(event.user_id) || "EarnTaka member" : "EarnTaka member";
    const provider = providerNames.get(event.provider) || fallbackLabel(event.provider);
    items.push({
      type: "offer",
      icon: "🪙",
      text: `${name} completed a task on ${provider} and earned ${Number(event.coins) || 0} coins`,
      created_at: event.created_at,
    });
  }
  const methodNames: Record<string, string> = {
    LTC: "Litecoin (LTC)",
    BTC: "Bitcoin (BTC)",
    bKash: "bKash",
    Nagad: "Nagad",
    "Mobile Recharge": "Mobile Recharge",
  };
  for (const payout of payouts.data || []) {
    const name = payout.user_id ? names.get(payout.user_id) || "EarnTaka member" : "EarnTaka member";
    const method = methodNames[payout.method] || payout.method;
    items.push({
      type: "withdrawal",
      icon: "💸",
      text: `${name} cashed out ${Number(payout.net_coins) || 0} coins via ${method}`,
      created_at: payout.paid_at,
    });
  }
  items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return json({
    items: items.slice(0, 12),
    settings: settings.data || {
      announcement_text: "", announcement_color: "#16a34a", announcement_active: false,
      ticker_speed_ms: 28000, live_activity_enabled: true,
    },
  });
});
