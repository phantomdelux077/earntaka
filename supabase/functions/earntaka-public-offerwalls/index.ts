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
  if (!supabaseUrl || !anonKey || !serviceKey || !authHeader?.startsWith("Bearer ")) {
    return response({ error: "Unauthorized" }, 401, allowed || PRODUCTION_ORIGIN);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return response({ error: "Unauthorized" }, 401, allowed || PRODUCTION_ORIGIN);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.from("provider_settings")
    .select("provider,display_name,website_url,public_note,currency,integration_type,enabled,integration_config")
    .eq("enabled", true)
    .eq("integration_type", "postback")
    .eq("currency", "USD")
    .order("display_name", { ascending: true });

  if (error) {
    console.error("Public offerwall provider lookup failed", error.message);
    return response({ error: "Offerwall providers could not be loaded" }, 503, allowed || PRODUCTION_ORIGIN);
  }

  const providers = (data || []).flatMap((provider) => {
    const config = provider.integration_config || {};
    const template = config.offerwall_url_template;
    if (config.adapter_ready !== true || typeof template !== "string" || !template.includes("{user_id}")) return [];
    try {
      const resolved = template
        .replaceAll("{user_id}", encodeURIComponent(authData.user.id))
        .replaceAll("{publisher_id}", encodeURIComponent(String(config.publisher_id || "")));
      const url = new URL(resolved);
      if (url.protocol !== "https:" || !url.hostname) return [];
      return [{
        id: provider.provider,
        name: provider.display_name,
        website_url: provider.website_url,
        public_note: provider.public_note,
        offerwall_url: url.toString(),
      }];
    } catch {
      return [];
    }
  });

  return response({ providers }, 200, allowed || PRODUCTION_ORIGIN);
});
