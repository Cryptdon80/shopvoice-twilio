// CORS for the split deploy: Vercel serves the pages, Fly serves the API.
// Only ShopVoice's own Vercel origins (production and previews) and local
// dev may call the API from a browser. Extra origins can be added with
// CORS_ORIGINS="https://example.com,https://other.example.com".
const VERCEL_ORIGIN = /^https:\/\/shopvoice-twilio(?:-[a-z0-9-]+)?\.vercel\.app$/i;
const LOCAL_ORIGIN = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i;

export function isAllowedOrigin(origin, extra = process.env.CORS_ORIGINS || "") {
  if (!origin) return false;
  if (VERCEL_ORIGIN.test(origin) || LOCAL_ORIGIN.test(origin)) return true;
  return extra.split(",").map((value) => value.trim()).filter(Boolean).includes(origin);
}

export function corsHeaders(origin, extra) {
  if (!isAllowedOrigin(origin, extra)) return {};
  return {
    // Credentialed browser requests require an exact allowed origin, never
    // "*", plus allow-credentials on both preflight and actual responses.
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-max-age": "86400",
    vary: "Origin, Access-Control-Request-Method, Access-Control-Request-Headers",
  };
}
