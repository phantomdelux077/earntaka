import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ALLOWED_ORIGIN = "https://earntaka.pages.dev";
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function validIp(value: string): boolean {
  const ip = value.trim();
  if (ip.length > 64) return false;
  if (ip.includes(".")) {
    const p = ip.split(".");
    return p.length === 4 && p.every(x => /^\d{1,3}$/.test(x) && Number(x) >= 0 && Number(x) <= 255);
  }
  return ip.includes(":") && /^[0-9a-fA-F:]+$/.test(ip) && ip.split(":").length <= 8;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("Origin");
  if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed" }, 403);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return json({ error: "Server configuration error" }, 500);
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data.user) return json({ error: "Unauthorized" }, 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (body?.event_type !== "session_seen") return json({ error: "Invalid event type" }, 400);
  const candidates: Array<[string, string | null]> = [
    ["cf-connecting-ip", req.headers.get("cf-connecting-ip")],
    ["x-real-ip", req.headers.get("x-real-ip")],
    ["x-forwarded-for", req.headers.get("x-forwarded-for")?.split(",")[0] || null],
  ];
  const found = candidates.find(([, value]) => !!value && validIp(value));
  const ip = found?.[1]?.trim() || null;
  const ipSource = found?.[0] || "unavailable";
  const country = (req.headers.get("cf-ipcountry") || "").trim().toUpperCase();
  const countryCode = /^[A-Z]{2}$/.test(country) ? country : null;
  const ua = (req.headers.get("user-agent") || "").slice(0, 500);
  const adminClient = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: insertError } = await adminClient.from("security_events").insert({
    user_id: data.user.id, event_type: "session_seen", observed_ip: ip,
    ip_source: ipSource, country_code: countryCode, user_agent: ua,
    vpn_proxy_status: "not_checked",
  });
  if (insertError) {
    console.error("Security event write failed", insertError.message);
    return json({ error: "Security event could not be recorded" }, 500);
  }
  return json({ success: true, ip_recorded: !!ip, country_recorded: !!countryCode, vpn_proxy_status: "not_checked" });
});
