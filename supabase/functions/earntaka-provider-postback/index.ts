import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const encoder = new TextEncoder();
const MAX_BODY_BYTES = 16 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function decryptCredentials(value: string, base64Key: string): Promise<Record<string, string>> {
  if (!value.startsWith("v1:")) throw new Error("Unsupported credential encryption format");
  const packed = fromBase64(value.slice(3));
  if (packed.length < 29) throw new Error("Invalid encrypted credentials");
  const keyBytes = fromBase64(base64Key);
  if (keyBytes.length !== 32) throw new Error("Invalid encryption key");
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const clear = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: packed.slice(0, 12) },
    key,
    packed.slice(12),
  );
  const parsed = JSON.parse(new TextDecoder().decode(clear));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid credentials");
  return parsed as Record<string, string>;
}

function getValue(source: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    return (value as Record<string, unknown>)[key];
  }, source);
}

function parsePayload(raw: string, contentType: string): Record<string, unknown> {
  if (contentType.includes("application/json")) {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("JSON body must be an object");
    return value as Record<string, unknown>;
  }
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(raw);
    const result: Record<string, unknown> = {};
    for (const [key, value] of params.entries()) {
      if (Object.prototype.hasOwnProperty.call(result, key)) throw new Error("Duplicate callback parameter");
      result[key] = value;
    }
    return result;
  }
  throw new Error("Use application/json or application/x-www-form-urlencoded");
}

function decodeSignature(value: string): Uint8Array | null {
  const normalized = value.trim().replace(/^sha256=/i, "");
  if (/^[0-9a-f]{64}$/i.test(normalized)) {
    return Uint8Array.from(normalized.match(/.{2}/g) || [], (part) => Number.parseInt(part, 16));
  }
  try {
    const decoded = fromBase64(normalized);
    return decoded.length === 32 ? decoded : null;
  } catch {
    return null;
  }
}

async function verifyHmac(raw: string, secret: string, supplied: string): Promise<boolean> {
  const actual = decodeSignature(supplied);
  if (!actual) return false;
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(raw)));
  if (expected.length !== actual.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) difference |= expected[index] ^ actual[index];
  return difference === 0;
}

function safeAmount(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim();
  if (!/^\d+(?:\.\d{1,8})?$/.test(raw)) return null;
  const amount = Number(raw);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = new URL(req.url);
  const provider = url.pathname.split("/").filter(Boolean).at(-1)?.toLowerCase() || "";
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(provider)) return json({ error: "Invalid provider endpoint" }, 404);

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) return json({ error: "Callback body is too large" }, 413);
  const raw = await req.text();
  if (encoder.encode(raw).length > MAX_BODY_BYTES) return json({ error: "Callback body is too large" }, 413);

  let payload: Record<string, unknown>;
  try {
    payload = parsePayload(raw, req.headers.get("content-type") || "");
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Invalid callback body" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = Deno.env.get("EARNTAKA_ENCRYPTION_KEY");
  if (!supabaseUrl || !serviceKey || !encryptionKey) {
    console.error("Offerwall postback environment is incomplete");
    return json({ error: "Server configuration error" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: config, error: configError } = await admin.from("provider_settings")
    .select("provider, enabled, integration_type, currency, coins_per_unit, user_id_param, transaction_id_param, amount_param, signature_param, status_param, currency_param, credentials_encrypted, integration_config")
    .eq("provider", provider).maybeSingle();

  if (configError) {
    console.error("Provider configuration lookup failed", configError.message);
    return json({ error: "Provider configuration unavailable" }, 503);
  }
  if (!config || !config.enabled || config.integration_type !== "postback") {
    return json({ error: "Provider is not active" }, 403);
  }

  const cfg = config.integration_config || {};
  if (String(config.currency).toUpperCase() !== "USD") {
    return json({ error: "The generic postback adapter currently supports USD providers only" }, 409);
  }
  if (cfg.adapter_ready !== true || cfg.signature_algorithm !== "hmac_sha256") {
    return json({ error: "Provider does not have a supported verified postback adapter" }, 409);
  }
  if (!config.credentials_encrypted) return json({ error: "Provider signing secret is missing" }, 503);

  let credentials: Record<string, string>;
  try {
    credentials = await decryptCredentials(config.credentials_encrypted, encryptionKey);
  } catch (error) {
    console.error("Provider credentials could not be decrypted", error instanceof Error ? error.message : "unknown");
    return json({ error: "Provider credentials unavailable" }, 503);
  }
  const signingSecret = credentials.postback_secret;
  if (typeof signingSecret !== "string" || signingSecret.length < 16) {
    return json({ error: "Provider signing secret is not configured" }, 503);
  }

  const allowedIps = Array.isArray(cfg.allowed_ips)
    ? cfg.allowed_ips.filter((value: unknown): value is string => typeof value === "string" && value.length > 0)
    : [];
  if (allowedIps.length) {
    const sourceIp = req.headers.get("cf-connecting-ip");
    if (!sourceIp || !allowedIps.includes(sourceIp)) return json({ error: "Callback source IP is not allowed" }, 403);
  }

  const signatureHeader = typeof cfg.signature_header === "string" ? cfg.signature_header.trim() : "";
  const suppliedSignature = signatureHeader ? req.headers.get(signatureHeader) || "" : "";
  if (!suppliedSignature || !await verifyHmac(raw, signingSecret, suppliedSignature)) {
    return json({ error: "Invalid callback signature" }, 401);
  }

  const transactionValue = getValue(payload, config.transaction_id_param);
  const transactionId = typeof transactionValue === "string" || typeof transactionValue === "number"
    ? String(transactionValue).trim() : "";
  if (!transactionId || transactionId.length > 200) return json({ error: "Invalid transaction ID" }, 400);

  const statusValue = getValue(payload, config.status_param);
  const status = statusValue === null || statusValue === undefined ? "" : String(statusValue);
  const successValue = typeof cfg.success_value === "string" ? cfg.success_value : "1";
  const reversalValue = typeof cfg.reversal_value === "string" ? cfg.reversal_value : "-1";
  const eventType = status === successValue ? "credit" : status === reversalValue ? "reversal" : null;
  if (!eventType) return json({ error: "Unrecognized completion status" }, 400);

  if (config.currency_param) {
    const callbackCurrency = getValue(payload, config.currency_param);
    if (callbackCurrency !== undefined && String(callbackCurrency).toUpperCase() !== String(config.currency).toUpperCase()) {
      return json({ error: "Callback currency does not match provider configuration" }, 400);
    }
  }

  let userId: string | null = null;
  let coins = 0;
  let payoutCents: number | null = null;
  let amount: number | null = null;

  if (eventType === "credit") {
    const userValue = getValue(payload, config.user_id_param);
    userId = typeof userValue === "string" ? userValue.trim() : "";
    if (!UUID_RE.test(userId)) return json({ error: "Invalid EarnTaka user ID" }, 400);

    amount = safeAmount(getValue(payload, config.amount_param));
    if (amount === null) return json({ error: "Invalid reward amount" }, 400);
    const minimum = Number(cfg.minimum_reward || 0);
    const maximum = Number(cfg.maximum_reward || 0);
    if ((minimum > 0 && amount < minimum) || (maximum > 0 && amount > maximum)) {
      return json({ error: "Reward amount is outside the configured limits" }, 400);
    }

    coins = Math.round(amount * Number(config.coins_per_unit));
    if (!Number.isSafeInteger(coins) || coins <= 0 || coins > 1000000000) {
      return json({ error: "Calculated reward is outside supported limits" }, 400);
    }
    payoutCents = Math.round(amount * 100);
    if (payoutCents < 1) return json({ error: "USD reward amount must be at least one cent" }, 400);
  }

  const metadata = {
    currency: String(config.currency),
    amount,
    source: "signed_generic_postback",
    source_ip: req.headers.get("cf-connecting-ip") || null,
    received_at: new Date().toISOString(),
  };
  const { data, error } = await admin.rpc("process_provider_postback", {
    p_provider: provider,
    p_transaction_id: transactionId,
    p_user_id: userId,
    p_coins: eventType === "credit" ? coins : null,
    p_event_type: eventType,
    p_payout_cents: payoutCents,
    p_metadata: metadata,
  });
  if (error) {
    console.error("Postback processing failed", provider, error.message);
    return json({ error: "Verified callback could not be processed" }, 503);
  }

  if (data?.success === false) {
    if (data.reason === "duplicate_transaction" || data.reason === "duplicate_reversal") {
      return json({ success: true, duplicate: true });
    }
    if (data.reason === "original_transaction_not_found") {
      return json({ error: "Original transaction was not found for reversal" }, 404);
    }
    return json({ error: "Callback was not applied", reason: data.reason || "rejected" }, 409);
  }
  return json({ success: true, event: data?.event, coins: data?.coins_credited ?? data?.coins_reversed ?? 0 });
});
