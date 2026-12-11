export interface Env {
  APP_ENV: string;
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

type AdminContext = { userId: string; role: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function readJwtClaims(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="))) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function requireAdmin(request: Request, env: Env): Promise<AdminContext | Response> {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return json({ error: "Authentication required" }, 401);

  // Ask Supabase Auth to validate the JWT; never trust decoded claims by themselves.
  const authResponse = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${token}` },
  });
  if (!authResponse.ok) return json({ error: "Invalid session" }, 401);
  const user = await authResponse.json() as { id?: string };
  if (!user.id) return json({ error: "Invalid session" }, 401);

  const claims = readJwtClaims(token);
  if (claims?.aal !== "aal2") return json({ error: "TOTP multi-factor verification required" }, 403);

  const membershipResponse = await fetch(
    `${env.SUPABASE_URL}/rest/v1/admin_users?user_id=eq.${encodeURIComponent(user.id)}&select=role&limit=1`,
    { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } },
  );
  if (!membershipResponse.ok) return json({ error: "Administrator authorization unavailable" }, 503);
  const memberships = await membershipResponse.json() as Array<{ role: string }>;
  if (!memberships.length) return json({ error: "Administrator access denied" }, 403);
  return { userId: user.id, role: memberships[0].role };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "earntaka-api" });
    }
    if (url.pathname.startsWith("/api/admin/")) {
      const admin = await requireAdmin(request, env);
      if (admin instanceof Response) return admin;
      // Protected route namespace is reserved for the next implementation phase.
      return json({ error: "Admin API action not implemented", actorRole: admin.role }, 501);
    }
    // No public webhook/postback endpoints are registered. Future provider
    // handlers must validate signatures and idempotency before any database write.
    return json({ error: "Not found" }, 404);
  },
};
