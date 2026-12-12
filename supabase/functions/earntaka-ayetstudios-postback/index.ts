import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const encoder = new TextEncoder();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reply(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function decryptCredentials(value: string, base64Key: string): Promise<Record<string, string>> {
  if (!value.startsWith("v1:")) throw new Error("Unsupported credential encryption format");
  const packed = fromBase64(value.slice(3));
  if (packed.length < 29) throw new Error("Invalid encrypted credentials");
  const keyBytes = fromBase64(base64Key);
  if (keyBytes.length !== 32) throw new Error("Invalid encryption key");
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: packed.slice(0, 12) }, key, packed.slice(12));
  const parsed = JSON.parse(new TextDecoder().decode(clear));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid credentials");
  return parsed as Record<string, string>;
}

function parsePositiveAmount(value: string | null): number | null {
  if (!value || !/^\d+(?:\.\d{1,8})?$/.test(value)) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

async function verifyAyetSignature(params: URLSearchParams, apiKey: string, supplied: string): Promise<boolean> {
  const entries = [...params.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const canonical = new URLSearchParams();
  for (const [key, value] of entries) canonical.append(key, value);
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(apiKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(canonical.toString())));
  const expected = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  if (!/^[0-9a-f]{64}$/i.test(supplied)) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ supplied.toLowerCase().charCodeAt(i);
  return mismatch === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "GET") return reply({ error: "Method not allowed" }, 405 });

  const url = new URL(req.url);
  const params = url.searchParams;
  const seen = new Set<string>();
  for (const [key] of params) {
    if (seen.has(key)) return reply({ error: "Duplicate callback parameter" }, 400);
    seen.add(key);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = Deno.env.get("EARNTAKA_ENCRYPTION_KEY");
  if (!supabaseUrl || !serviceKey || !encryptionKey) {
    console.error("ayeT callback environment is incomplete");
    return reply({ error: "Server configuration error" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: config, error: configError } = await admin.from("provider_settings")
    .select("provider, enabled, integration_type, currency, coins_per_unit, credentials_encrypted, integration_config")
    .eq("provider", "ayetstudios").maybeSingle();

  if (configError) {
    console.error("ayeT provider configuration lookup failed", configError.message);
    return reply({ error: "Provider configuration unavailable" }, 503);
  }
  if (!config || !config.enabled || config.integration_type !== "postback" ||
      String(config.currency).toUpperCase() !== "USD") {
    return reply({ error: "ayeT provider is not active" }, 403);
  }
  const integrationConfig = config.integration_config || {};
  if (integrationConfig.adapter_ready !== true || integrationConfig.signature_algorithm !== "hmac_sha256") {
    return reply({ error: "ayeT callback adapter is not configured" }, 503);
  }
  if (!config.credentials_encrypted) return reply({ error: "ayeT publisher API key is not configured" }, 503);

  let credentials: Record<string, string>;
  try {
    credentials = await decryptCredentials(config.credentials_encrypted, encryptionKey);
  } catch (error) {
    console.error("ayeT credentials could not be decrypted", error instanceof Error ? error.message : "unknown");
    return reply({ error: "ayeT credentials unavailable" }, 503);
  }
  const apiKey = credentials.publisher_api_key;
  if (typeof apiKey !== "string" || apiKey.length < 16) {
    return reply({ error: "ayeT publisher API key is missing" }, 503);
  }

  const suppliedHash = req.headers.get("X-Ayetstudios-Security-Hash") || "";
  if (!suppliedHash || !await verifyAyetSignature(params, apiKey, suppliedHash)) {
    return reply({ error: "Invalid ayeT callback signature" }, 401);
  }

  const callbackType = params.get("callback_type") || "conversion";
  // Non-billable event callbacks can share a transaction ID with a paid conversion.
  if (["installation", "optional", "iap", "iaa"].includes(callbackType)) {
    return reply({ success: true, ignored: true, callback_type: callbackType });
  }
  if (callbackType !== "conversion" && callbackType !== "chargeback") return reply({ error: "Unsupported callback type" }, 400);

  const transactionRaw = params.get("transaction_id") || "";
  const isChargeback = params.get("is_chargeback") === "1" || callbackType === "chargeback";
  const transactionId = (transactionRaw.startsWith("r-") ? transactionRaw.slice(2) : transactionRaw).trim();
  if (!transactionId || transactionId.length > 200) return reply({ error: "Invalid transaction ID" }, 400);

  const metadata = {
    source: "ayetstudios_signed_callback",
    callback_type: callbackType,
    click_id: params.get("click_id"),
    placement_identifier: params.get("placement_identifier"),
    adslot_id: params.get("adslot_id"),
    callback_ts: params.get("callback_ts"),
    received_at: new Date().toISOString(),
  };

  if (isChargeback) {
    const { data, error } = await admin.rpc("process_provider_postback", {
      p_provider: "ayetstudios",
      p_transaction_id: transactionId,
      p_user_id: null,
      p_coins: null,
      p_event_type: "reversal",
      p_payout_cents: null,
      p_metadata: metadata,
    });
    if (error) {
      console.error("ayeT reversal processing failed", error.message);
      return reply({ error: "Verified reversal could not be processed" }, 503);
    }
    if (data?.success === false && data.reason === "duplicate_reversal") {
      return reply({ success: true, duplicate: true });
    }
    if (data?.success === false) return reply({ error: "Reversal was not applied", reason: data.reason || "rejected" }, 409);
    return reply({ success: true, event: "reversed", coins: data?.coins_reversed ?? 0 });
  }

  const userId = (params.get("external_identifier") || params.get("uid") || "").trim();
  if (!UUID_RE.test(userId)) return reply({ error: "Invalid EarnTaka user identifier" }, 400);
  const payout = parsePositiveAmount(params.get("payout_usd"));
  if (payout === null) return reply({ error: "Invalid USD payout" }, 400);
  const coins = Math.round(payout * Number(config.coins_per_unit));
  const payoutCents = Math.round(payout * 100);
  if (!Number.isSafeInteger(coins) || coins <= 0 || coins > 1000000000 || payoutCents <= 0) {
    return reply({ error: "Calculated reward is outside supported limits" }, 400);
  }

  const { data, error } = await admin.rpc("process_provider_postback", {
    p_provider: "ayetstudios",
    p_transaction_id: transactionId,
    p_user_id: userId,
    p_coins: coins,
    p_event_type: "credit",
    p_payout_cents: payoutCents,
    p_metadata: { ...metadata, payout_usd: payout },
  });
  if (error) {
    console.error("ayeT conversion processing failed", error.message);
    return reply({ error: "Verified conversion could not be processed" }, 503);
  }
  if (data?.success === false && data.reason === "duplicate_transaction") {
    return reply({ success: true, duplicate: true });
  }
  if (data?.success === false) return reply({ error: "Conversion was not applied", reason: data.reason || "rejected" }, 409);
  return reply({ success: true, event: "credited", coins: data?.coins_credited ?? coins });
});
