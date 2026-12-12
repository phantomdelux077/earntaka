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
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("Origin");
  if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed" }, 403);
  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return json({ error: "Service unavailable" }, 503);
  const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  // Only surface genuine activity from the last 24 hours; never replay old signups forever.
  const activitySince = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const [settings, profiles, events, payouts] = await Promise.all([
    db.from("site_presentation_settings").select("announcement_text, announcement_color, announcement_active, ticker_speed_ms, live_activity_enabled").eq("id", 1).maybeSingle(),
    db.from("profiles").select("created_at").gte("created_at", activitySince).order("created_at", { ascending: false }).limit(6),
    db.from("provider_events").select("provider, coins, status, payload, created_at")
      .in("status", ["credited", "approved", "completed", "success"]).gte("created_at", activitySince).order("created_at", { ascending: false }).limit(10),
    db.from("withdrawals").select("method, net_coins, paid_at, created_at")
      .eq("status", "paid").gte("paid_at", activitySince).order("paid_at", { ascending: false }).limit(6),
  ]);
  if (settings.error || profiles.error || events.error || payouts.error) {
    console.error("Live activity query failed");
    return json({ error: "Activity temporarily unavailable" }, 503);
  }
  const items: Array<{ type: string; icon: string; text: string; created_at: string }> = [];
  for (const p of profiles.data || []) items.push({ type: "signup", icon: "👤", text: "A new member joined EarnTaka", created_at: p.created_at });
  for (const ev of events.data || []) {
    const p = (ev.payload && typeof ev.payload === "object") ? ev.payload as Record<string, unknown> : {};
    const raw = p.offer_name || p.offer || p.name || p.title || p.campaign_name;
    const offer = typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 80) : "a verified offer";
    items.push({ type: "offer", icon: "🪙", text: `A member earned ${Number(ev.coins) || 0} coins from ${offer}`, created_at: ev.created_at });
  }
  for (const w of payouts.data || []) if (w.method === "LTC") items.push({ type: "withdrawal", icon: "Ł", text: `A member received an LTC payout of ${Number(w.net_coins) || 0} coins`, created_at: w.paid_at || w.created_at });
  items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return json({ items: items.slice(0, 12), settings: settings.data || { announcement_text: "", announcement_color: "#16a34a", announcement_active: false, ticker_speed_ms: 28000, live_activity_enabled: true } });
});
