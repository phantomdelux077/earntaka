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

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BECH32_ALPHABET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
async function sha256(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}
async function isLitecoinMainnetAddress(value: string): Promise<boolean> {
  if (value.length < 26 || value.length > 90) return false;
  if (/^[LM][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(value)) {
    let number = 0n;
    for (const char of value) {
      const digit = BASE58_ALPHABET.indexOf(char);
      if (digit < 0) return false;
      number = number * 58n + BigInt(digit);
    }
    const decoded: number[] = [];
    while (number > 0n) { decoded.unshift(Number(number & 255n)); number >>= 8n; }
    for (let i = 0; i < value.length && value[i] === "1"; i++) decoded.unshift(0);
    if (decoded.length !== 25) return false;
    const payload = new Uint8Array(decoded.slice(0, 21));
    const checksum = decoded.slice(21);
    if (payload[0] !== 0x30 && payload[0] !== 0x32) return false;
    const first = await sha256(payload);
    const second = await sha256(first);
    return checksum.every((byte, index) => byte === second[index]);
  }
  if (value !== value.toLowerCase() && value !== value.toUpperCase()) return false;
  const normalized = value.toLowerCase();
  if (!normalized.startsWith("ltc1")) return false;
  const separator = normalized.lastIndexOf("1");
  if (separator < 1 || separator + 7 > normalized.length || normalized.length > 90) return false;
  const hrp = normalized.slice(0, separator);
  if (hrp !== "ltc") return false;
  const data = [...normalized.slice(separator + 1)].map(char => BECH32_ALPHABET.indexOf(char));
  if (data.some(value => value < 0)) return false;
  const polymod = (values: number[]) => {
    const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const value of values) {
      const top = chk >>> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ value;
      for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= generators[i];
    }
    return chk >>> 0;
  };
  const hrpExpand = [...hrp].map(char => char.charCodeAt(0) >>> 5)
    .concat([0], [...hrp].map(char => char.charCodeAt(0) & 31));
  if (polymod(hrpExpand.concat(data)) !== 1) return false;
  const payload = data.slice(0, -6);
  if (payload.length < 1 || payload[0] !== 0) return false;
  let accumulator = 0, bits = 0;
  const program: number[] = [];
  for (const value of payload.slice(1)) {
    accumulator = (accumulator << 5) | value;
    bits += 5;
    if (bits >= 8) { bits -= 8; program.push((accumulator >>> bits) & 255); }
  }
  if (bits >= 5 || ((accumulator << (8 - bits)) & 255) !== 0) return false;
  return program.length === 20 || program.length === 32;
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const origin = req.headers.get("Origin");
  if (origin && origin !== ALLOWED_ORIGIN) return jsonResponse({ error: "Origin not allowed" }, 403);
  const contentLength = Number(req.headers.get("Content-Length") || 0);
  if (contentLength > 8192) return jsonResponse({ error: "Request too large" }, 413);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = Deno.env.get("EARNTAKA_ENCRYPTION_KEY");
  if (!supabaseUrl || !serviceKey || !encryptionKey) {
    console.error("Withdrawal function configuration missing");
    return jsonResponse({ error: "Server configuration error" }, 500);
  }

  // Supabase's gateway has already cryptographically verified this JWT because
  // verify_jwt remains enabled for this function. Read the verified identity
  // claims directly instead of calling Auth /user again. That extra getUser()
  // round-trip rejected valid ES256 user tokens in production.
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return jsonResponse({ error: "Unauthorized" }, 401);
  let claims: Record<string, unknown>;
  try {
    const token = authHeader.slice(7).trim();
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error("Malformed JWT");
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")));
  } catch {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }
  const userId = typeof claims.sub === "string" ? claims.sub : "";
  const issuer = typeof claims.iss === "string" ? claims.iss : "";
  const role = typeof claims.role === "string" ? claims.role : "";
  const expiresAt = typeof claims.exp === "number" ? claims.exp : 0;
  if (!UUID_RE.test(userId) || issuer !== `${supabaseUrl}/auth/v1` ||
      role !== "authenticated" || expiresAt <= Math.floor(Date.now() / 1000)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }
  const user = { id: userId };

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

  const requestKey = typeof body.request_key === "string" ? body.request_key.trim() : "";
  const coins = body.coins;
  const method = typeof body.method === "string" ? body.method.trim() : "";
  const destination = typeof body.destination === "string" ? body.destination.trim() : "";

  if (!UUID_RE.test(requestKey)) return jsonResponse({ error: "Invalid request key" }, 400);
  if (typeof coins !== "number" || !Number.isSafeInteger(coins) || coins < 50 || coins > 1000000000) {
    return jsonResponse({ error: "Withdrawal amount must be a whole number of at least 50 coins" }, 400);
  }
  if (method !== "LTC") return jsonResponse({ error: "Only Litecoin (LTC) withdrawals are supported" }, 400);
  if (!await isLitecoinMainnetAddress(destination)) {
    return jsonResponse({ error: "Enter a recognized Litecoin mainnet address format (LTC1, L or M)" }, 400);
  }

  let encryptedDestination: string;
  try {
    encryptedDestination = await encryptDestination(destination, encryptionKey);
  } catch (error) {
    console.error("Destination encryption failed");
    return jsonResponse({ error: "Unable to securely process withdrawal destination" }, 500);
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
    if (/Insufficient coin balance/i.test(msg)) return jsonResponse({ error: "Insufficient coin balance" }, 409);
    if (/currently available/i.test(msg)) return jsonResponse({ error: "This withdrawal method is currently unavailable" }, 409);
    if (/exceed the fee/i.test(msg)) return jsonResponse({ error: "Withdrawal amount must exceed the current fee" }, 400);
    if (/Request key conflict/i.test(msg)) return jsonResponse({ error: "Request key conflict; retry with a new request" }, 409);
    if (/Not authorized/i.test(msg)) return jsonResponse({ error: "Server authorization error" }, 500);
    return jsonResponse({ error: "Withdrawal could not be created. Please try again." }, 400);
  }
  // Supabase Edge Functions are directly callable; client-supplied proxy headers are not trusted evidence.
  const { error: securityLogError } = await adminClient.from("security_events").insert({
    user_id: user.id, event_type: "withdrawal_requested",
    observed_ip: null,
    ip_source: "unavailable",
    country_code: null,
    user_agent: (req.headers.get("user-agent") || "").slice(0, 500),
    vpn_proxy_status: "not_checked",
  });
  if (securityLogError) console.error("Withdrawal security metadata could not be recorded", securityLogError.message);
  return jsonResponse(data, 200);
});