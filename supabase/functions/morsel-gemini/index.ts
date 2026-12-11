// Morsel AI proxy: forwards Gemini requests so the API key stays on the
// server instead of on each device.
//
// Names are prefixed with "morsel" so this can share a Supabase project with
// other apps (e.g. Qorvexa) without replacing their functions or secrets.
//
// Deploy (Supabase CLI, from the Morsel folder):
//   supabase link --project-ref <your-project-ref>
//   supabase secrets set MORSEL_GEMINI_API_KEY=AIza...
//   supabase functions deploy morsel-gemini
// Optional: only accept calls from your app's address
//   supabase secrets set MORSEL_ALLOWED_ORIGIN=https://your-site.example
//
// Calls must carry your project's anon key (the app sends it). Until the app
// has sign-in, anyone who has that key can use this proxy, so set a spending
// limit for the key in Google AI Studio.

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";
const MODEL_PATTERN = /^gemini-[a-z0-9.\-]{1,60}$/;
const MAX_BODY_BYTES = 8 * 1024 * 1024; // room for one label photo

function corsHeaders(req) {
  const allowed = Deno.env.get("MORSEL_ALLOWED_ORIGIN") || "*";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function reply(req, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

export async function handle(req) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return reply(req, 405, { error: { message: "Use POST" } });

  const allowed = Deno.env.get("MORSEL_ALLOWED_ORIGIN");
  const origin = req.headers.get("origin");
  if (allowed && origin && origin !== allowed) {
    return reply(req, 403, { error: { message: "Origin not allowed" } });
  }

  const apiKey = Deno.env.get("MORSEL_GEMINI_API_KEY");
  if (!apiKey) return reply(req, 500, { error: { message: "MORSEL_GEMINI_API_KEY secret is not set" } });

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return reply(req, 413, { error: { message: "Request too large" } });

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply(req, 400, { error: { message: "Body must be JSON" } });
  }
  const model = String(body?.model || "");
  if (!MODEL_PATTERN.test(model)) return reply(req, 400, { error: { message: "Unknown model" } });
  if (!Array.isArray(body.contents)) return reply(req, 400, { error: { message: "contents is required" } });

  // Forward only what the app needs; nothing else reaches Google.
  const upstream = await fetch(GEMINI_BASE + model + ":generateContent", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: body.contents,
      generationConfig: body.generationConfig || {},
    }),
  });

  // Pass Google's status through: the app moves to the next model on 404.
  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

Deno.serve(handle);
