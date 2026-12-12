type CloudflareRequest = Request & { cf?: { country?: string } };

export async function onRequestGet({ request }: { request: CloudflareRequest }): Promise<Response> {
  const candidate = String(request.cf?.country || "").toUpperCase();
  const countryCode = /^[A-Z]{2}$/.test(candidate) && candidate !== "XX" && candidate !== "T1"
    ? candidate
    : null;

  return new Response(JSON.stringify({ country_code: countryCode }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
