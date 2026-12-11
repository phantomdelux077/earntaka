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
function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
async function encryptDestination(plainText: string, base64Key: string): Promise<string> {
  const keyBytes = fromBase64(base64Key);
  if (keyBytes.length !== 32) throw new Error("Invalid encryption key length");
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plainText),
  );
  return `v1:${toBase64(iv)}:${toBase64(new Uint8Array(cipher))}`;
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isLitecoinMainnetAddress(value: string): boolean {
  if (value.length < 26 || value.length > 90) return false;
  if (/^[LM][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(value)) return true;
  const normalized = value.toLowerCase();
  if (value !== normalized && value !== value.toUpperCase()) return false;
  return /^ltc1[ac-hj-np-z02-9]{11,87}$/.test(normalized);
}
function validObservedIp(value: string): boolean {
  const ip = value.trim();
  if (ip.length > 64) return false;
  if (ip.includes(".")) {
    const parts = ip.split(".");
    return parts.length === 4 && parts.every(part => /^\\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255);
  }
  return ip.includes(":") && /^[0-9a-fA-F:]+$/.test(ip) && ip.split(":").length <= 8;
}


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
  const contentLength = Number(req.headers.get("Content-Length") || 0);
  if (contentLength > 8192) return respond({ error: "Request too large" }, 413);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = Deno.env.get("EARNTAKA_ENCRYPTION_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey || !encryptionKey) {
    console.error("Withdrawal function configuration missing");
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

  const requestKey = typeof body.request_key === "string" ? body.request_key.trim() : "";
  const coins = body.coins;
  const method = typeof body.method === "string" ? body.method.trim() : "";
  const destination = typeof body.destination === "string" ? body.destination.trim() : "";

  if (!UUID_RE.test(requestKey)) return respond({ error: "Invalid request key" }, 400);
  if (typeof coins !== "number" || !Number.isSafeInteger(coins) || coins < 50 || coins > 1000000000) {
    return respond({ error: "Withdrawal amount must be a whole number of at least 50 coins" }, 400);
  }
  if (method !== "LTC") return respond({ error: "Only Litecoin (LTC) withdrawals are supported" }, 400);
  if (!isLitecoinMainnetAddress(destination)) {
    return respond({ error: "Enter a recognized Litecoin mainnet address format (LTC1, L or M)" }, 400);
  }

  let encryptedDestination: string;
  try {
    encryptedDestination = await encryptDestination(destination, encryptionKey);
  } catch (error) {
    console.error("Destination encryption failed");
    return respond({ error: "Unable to securely process withdrawal destination" }, 500);
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await adminClient.rpc("create_withdrawal", {
    p_user_id: user.id,
    p_request_key: requestKey,
    p_coins: coins,
    p_method: method,
    p_destination_encrypted: encryptedDestination,
  });

  if (error) {
    console.error("Withdrawal RPC rejected request", error.code, error.message);
    const msg = error.message || "";
    if (/Insufficient coin balance/i.test(msg)) return respond({ error: "Insufficient coin balance" }, 409);
    if (/currently available/i.test(msg)) return respond({ error: "This withdrawal method is currently unavailable" }, 409);
    if (/exceed the fee/i.test(msg)) return respond({ error: "Withdrawal amount must exceed the current fee" }, 400);
    if (/Request key conflict/i.test(msg)) return respond({ error: "Request key conflict; retry with a new request" }, 409);
    if (/Not authorized/i.test(msg)) return respond({ error: "Server authorization error" }, 500);
    return respond({ error: "Withdrawal could not be created. Please try again." }, 400);
  }
  const ipCandidates: Array<[string, string | null]> = [
    ["cf-connecting-ip", req.headers.get("cf-connecting-ip")],
    ["x-real-ip", req.headers.get("x-real-ip")],
    ["x-forwarded-for", req.headers.get("x-forwarded-for")?.split(",")[0] || null],
  ];
  const observed = ipCandidates.find(([, value]) => !!value && validObservedIp(value));
  const country = (req.headers.get("cf-ipcountry") || "").trim().toUpperCase();
  const countryCode = /^[A-Z]{2}$/.test(country) ? country : null;
  const { error: securityLogError } = await adminClient.from("security_events").insert({
    user_id: user.id, event_type: "withdrawal_requested",
    observed_ip: observed?.[1]?.trim() || null,
    ip_source: observed?.[0] || "unavailable",
    country_code: countryCode,
    user_agent: (req.headers.get("user-agent") || "").slice(0, 500),
    vpn_proxy_status: "not_checked",
  });
  if (securityLogError) console.error("Withdrawal security metadata could not be recorded", securityLogError.message);
  return respond(data, 200);
});