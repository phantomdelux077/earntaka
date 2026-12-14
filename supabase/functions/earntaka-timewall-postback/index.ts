import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const encoder = new TextEncoder();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function text(body: string, status: number) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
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

function validDecimal(value: string, allowNegative = false): boolean {
  return (allowNegative ? /^-?\d+(?:\.\d{1,8})?$/ : /^\d+(?:\.\d{1,8})?$/).test(value);
}

async function verifyTimewallHash(userId: string, exactRevenue: string, secret: string, supplied: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/i.test(supplied)) return false;
  // TimeWall's documented signature is SHA-256(userID + exact revenue text + Postback Hash secret).
  // Do not round, pad, or otherwise normalize the revenue text before hashing.
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(userId + exactRevenue + secret)));
  const expected = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= expected.charCodeAt(index) ^ supplied.toLowerCase().charCodeAt(index);
  }
  return difference === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const params = new URL(req.url).searchParams;
  const seen = new Set<string>();
  for (const [key] of params) {
    if (seen.has(key)) return json({ error: "Duplicate callback parameter" }, 400);
    seen.add(key);
  }

  const userId = params.get("user") || "";
  const amountRaw = params.get("amount") || "";
  const revenueRaw = params.get("revenue") || "";
  const transactionId = params.get("txid") || "";
  const eventType = params.get("type") || "";
  const suppliedHash = params.get("hash") || "";
  const originalTransactionId = params.get("original_txid") || "";

  if (!UUID_RE.test(userId) || !transactionId || transactionId.length > 200 ||
      !validDecimal(revenueRaw, true) || !validDecimal(amountRaw, true) ||
      !new Set(["credit", "chargeback", "hold", "hold_cancelled", "non_payable_event"]).has(eventType)) {
    return json({ error: "Invalid TimeWall callback parameters" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const encryptionKey = Deno.env.get("EARNTAKA_ENCRYPTION_KEY");
  if (!supabaseUrl || !serviceKey || !encryptionKey) {
    console.error("TimeWall postback environment is incomplete");
    return json({ error: "Server configuration error" }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: config, error: configError } = await admin.from("provider_settings")
    .select("provider,enabled,integration_type,currency,coins_per_unit,credentials_encrypted,integration_config")
    .eq("provider", "timewall").maybeSingle();

  if (configError) {
    console.error("TimeWall provider configuration lookup failed", configError.message);
    return json({ error: "Provider configuration unavailable" }, 503);
  }
  const cfg = config?.integration_config || {};
  if (!config || !config.enabled || config.integration_type !== "postback" ||
      String(config.currency).toUpperCase() !== "USD" || cfg.adapter_ready !== true ||
      cfg.approval_status !== "approved" || cfg.signature_algorithm !== "sha256_concat") {
    return json({ error: "TimeWall placement is not active" }, 403);
  }
  if (!config.credentials_encrypted) return json({ error: "TimeWall Postback Hash secret is missing" }, 503);

  let credentials: Record<string, string>;
  try {
    credentials = await decryptCredentials(config.credentials_encrypted, encryptionKey);
  } catch (error) {
    console.error("TimeWall credentials could not be decrypted", error instanceof Error ? error.message : "unknown");
    return json({ error: "TimeWall credentials unavailable" }, 503);
  }
  const secret = credentials.postback_secret;
  if (typeof secret !== "string" || secret.length < 16) {
    return json({ error: "TimeWall Postback Hash secret is not configured" }, 503);
  }
  if (!await verifyTimewallHash(userId, revenueRaw, secret, suppliedHash)) {
    return json({ error: "Invalid TimeWall callback hash" }, 401);
  }

  // These notices carry no payable value. A valid hash is still required.
  if (eventType === "hold" || eventType === "hold_cancelled" || eventType === "non_payable_event") {
    return json({ success: true, ignored: true, type: eventType });
  }

  const revenue = Number(revenueRaw);
  const currencyAmount = Number(amountRaw);
  if (!Number.isFinite(revenue) || !Number.isFinite(currencyAmount)) {
    return json({ error: "Invalid TimeWall amount" }, 400);
  }

  if (eventType === "credit") {
    if (revenue <= 0 || currencyAmount <= 0 || !Number.isSafeInteger(currencyAmount) ||
        currencyAmount > 1000000000) {
      return json({ error: "Invalid TimeWall credit amount" }, 400);
    }
    const expectedCoins = Math.round(revenue * Number(config.coins_per_unit));
    if (!Number.isSafeInteger(expectedCoins) || expectedCoins !== currencyAmount) {
      return json({ error: "TimeWall currency amount does not match the configured 80-coins-per-USD rate" }, 409);
    }
    const payoutCents = Math.round(revenue * 100);
    if (payoutCents < 1) return json({ error: "USD revenue is below the supported finance precision" }, 400);

    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("id").eq("id", userId).maybeSingle();
    if (profileError) {
      console.error("TimeWall user lookup failed", profileError.message);
      return json({ error: "User lookup unavailable" }, 503);
    }
    if (!profile) return text("userid not found", 404);

    const { data, error } = await admin.rpc("process_provider_postback", {
      p_provider: "timewall",
      p_transaction_id: transactionId,
      p_user_id: userId,
      p_coins: currencyAmount,
      p_event_type: "credit",
      p_payout_cents: payoutCents,
      p_metadata: {
        source: "timewall_sha256_get_postback",
        timewall_type: eventType,
        currency_amount: amountRaw,
        revenue_usd: revenueRaw,
        withdraw_id: params.get("withdrawid"),
        offer_name: params.get("offername"),
        received_at: new Date().toISOString(),
      },
    });
    if (error) {
      console.error("TimeWall credit processing failed", error.message);
      return json({ error: "Verified TimeWall credit could not be processed" }, 503);
    }
    if (data?.success === false && data.reason === "duplicate_transaction") {
      return json({ success: true, duplicate: true });
    }
    if (data?.success === false) return json({ error: "TimeWall credit was not applied", reason: data.reason || "rejected" }, 409);
    return json({ success: true, event: "credited", coins: data?.coins_credited ?? currencyAmount });
  }

  // A chargeback must identify the original credit; the RPC reverses that exact
  // original transaction once, preventing duplicate deductions on TimeWall retries.
  if (eventType === "chargeback") {
    if (revenue >= 0 || currencyAmount >= 0 || !originalTransactionId || originalTransactionId.length > 200) {
      return json({ error: "TimeWall chargeback requires negative amounts and original_txid" }, 400);
    }
    const originalRevenueCents = Math.round(Math.abs(revenue) * 100);
    const originalLookup = await admin.from("provider_events")
      .select("coins,status").eq("provider", "timewall")
      .eq("provider_transaction_id", originalTransactionId).maybeSingle();
    if (originalLookup.error) {
      console.error("TimeWall original credit lookup failed", originalLookup.error.message);
      return json({ error: "Original TimeWall credit lookup failed" }, 503);
    }
    if (!originalLookup.data) return json({ error: "Original TimeWall credit was not found" }, 404);
    if (originalLookup.data.status === "reversed") return json({ success: true, duplicate: true });
    const originalFinance = await admin.from("offerwall_postbacks")
      .select("payout_cents").eq("provider", "timewall")
      .eq("provider_transaction_id", originalTransactionId).maybeSingle();
    if (originalFinance.error || !originalFinance.data) {
      console.error("TimeWall original finance record lookup failed", originalFinance.error?.message);
      return json({ error: "Original TimeWall finance record is unavailable" }, 503);
    }
    // The shared finance RPC performs a full reversal. Refuse a partial/mismatched
    // callback rather than deducting more coins or USD revenue than TimeWall reversed.
    if (Math.abs(currencyAmount) !== Number(originalLookup.data.coins) ||
        originalRevenueCents !== Number(originalFinance.data.payout_cents)) {
      return json({ error: "TimeWall chargeback does not match the original credit in full" }, 409);
    }
    const { data, error } = await admin.rpc("process_provider_postback", {
      p_provider: "timewall",
      p_transaction_id: originalTransactionId,
      p_user_id: null,
      p_coins: null,
      p_event_type: "reversal",
      p_payout_cents: null,
      p_metadata: {
        source: "timewall_sha256_get_postback",
        timewall_type: eventType,
        chargeback_transaction_id: transactionId,
        currency_amount: amountRaw,
        revenue_usd: revenueRaw,
        original_txid: originalTransactionId,
        received_at: new Date().toISOString(),
      },
    });
    if (error) {
      console.error("TimeWall chargeback processing failed", error.message);
      return json({ error: "Verified TimeWall chargeback could not be processed" }, 503);
    }
    if (data?.success === false && data.reason === "duplicate_reversal") {
      return json({ success: true, duplicate: true });
    }
    if (data?.success === false) {
      if (data.reason === "original_transaction_not_found") return json({ error: "Original TimeWall credit was not found" }, 404);
      return json({ error: "TimeWall chargeback was not applied", reason: data.reason || "rejected" }, 409);
    }
    return json({ success: true, event: "reversed", coins: data?.coins_reversed ?? 0 });
  }

  return json({ error: "Unsupported TimeWall event" }, 400);
});
