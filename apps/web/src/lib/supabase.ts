import { createClient } from "@supabase/supabase-js";

const url =
  import.meta.env.VITE_SUPABASE_URL ||
  "https://mfzdowwfbrwbnrliprsx.supabase.co";

const publishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  "sb_publishable_D7GQEVwNmheMQKLXeuMYVA_W7UniOta";

// This is the same project and publishable key already used by the live
// EarnTaka app.js and the existing admin app. No privileged key is exposed.
export const supabase = createClient(url, publishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});