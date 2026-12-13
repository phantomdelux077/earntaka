import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PRODUCTION_ORIGIN = "https://earntaka.pages.dev";
const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Cache-Control": "no-store",
};

function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.port) return null;
    if (url.hostname === "earntaka.pages.dev" ||
        (url.hostname.endsWith(".earntaka.pages.dev") && url.hostname.length > ".earntaka.pages.dev".length)) {
      return origin;
    }
  } catch { /* Invalid origin. */ }
  return null;
}

function response(body: unknown, status = 200, origin = PRODUCTION_ORIGIN) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Access-Control-Allow-Origin": origin, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const allowed = allowedOrigin(origin);
  if (req.method === "OPTIONS") {
    if (origin && !allowed) return new Response(null, { status: 403 });
    return new Response(null, {
      status: 204,
      headers: { ...corsHeaders, "Access-Control-Allow-Origin": allowed || PRODUCTION_ORIGIN },
    });
  }
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405, allowed || PRODUCTION_ORIGIN);
  if (origin && !allowed) return response({ error: "Origin not allowed" }, 403, PRODUCTION_ORIGIN);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authHeader = req.headers.get("Authorization");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return response({ error: "Service unavailable" }, 503, allowed || PRODUCTION_ORIGIN);
  }

  let userId: string | null = null;
  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) return response({ error: "Unauthorized" }, 401, allowed || PRODUCTION_ORIGIN);
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return response({ error: "Unauthorized" }, 401, allowed || PRODUCTION_ORIGIN);
    userId = authData.user.id;
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.from("provider_settings")
    .select("provider,display_name,website_url,currency,integration_type,enabled,integration_config")
    .eq("enabled", true)
    .eq("integration_type", "postback")
    .eq("currency", "USD")
    .order("display_name", { ascending: true });

  if (error) {
    console.error("Public offerwall provider lookup failed", error.message);
    return response({ error: "Offerwall providers could not be loaded" }, 503, allowed || PRODUCTION_ORIGIN);
  }

  const { data: campaignData, error: campaignError } = await admin.from("reward_campaigns")
    .select("id,name,min_offer_value_cents,reward_coins")
    .eq("enabled", true)
    .order("min_offer_value_cents", { ascending: true });
  if (campaignError) console.error("Public reward campaign lookup failed", campaignError.message);

  const offerwallProviders: Array<Record<string, string>> = [];
  const surveyProviders: Array<Record<string, string>> = [];

  for (const provider of data || []) {
    const config = provider.integration_config || {};
    if (config.adapter_ready !== true) continue;

    const resolveProviderUrl = (template: unknown): string | null => {
      if (!userId || typeof template !== "string" || !template.includes("{user_id}")) return null;
      try {
        const resolved = template
          .replaceAll("{user_id}", encodeURIComponent(authData.user.id))
          .replaceAll("{publisher_id}", encodeURIComponent(String(config.publisher_id || "")));
        const url = new URL(resolved);
        if (url.protocol !== "https:" || !url.hostname) return null;
        return url.toString();
      } catch {
        return null;
      }
    };

    const base = {
      id: provider.provider,
      name: provider.display_name,
      website_url: provider.website_url || "",
    };
    const offerwallUrl = resolveProviderUrl(config.offerwall_url_template);
    if (offerwallUrl) offerwallProviders.push({ ...base, offerwall_url: offerwallUrl });

    // Survey providers must be explicitly configured with their own URL template.
    // An offerwall URL is never silently presented as a survey wall.
    const surveyUrl = resolveProviderUrl(config.survey_url_template);
    if (surveyUrl) surveyProviders.push({ ...base, survey_url: surveyUrl });
  }

  return response({
    offerwall_providers: offerwallProviders,
    survey_providers: surveyProviders,
    reward_campaigns: campaignData || [],
    // Keep the original field for older clients during rollout.
    providers: offerwallProviders,
  }, 200, allowed || PRODUCTION_ORIGIN);
});
