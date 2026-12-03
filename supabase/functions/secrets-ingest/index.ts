// MINDOS secrets-ingest: one-time bridge that stores the FCM service account
// JSON in app_secrets (service-role only). It exists so the key can move from
// the browser straight into this project without ever being written anywhere
// else. Caller must be an authenticated user whose id is in ALLOWED_USER_IDS;
// delete this function as soon as the key is stored.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const ALLOWED_USER_IDS = ["e89b41d8-b6c8-40b2-bc62-f5aaf210d8df"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "unauthorized" }, 401);

  const caller = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return json({ error: "unauthorized" }, 401);
  if (!ALLOWED_USER_IDS.includes(user.id)) return json({ error: "forbidden" }, 403);

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const sa = body?.service_account as Record<string, unknown> | undefined;
  if (!sa || typeof sa.private_key !== "string" || typeof sa.client_email !== "string") {
    return json({ error: "service_account_required" }, 400);
  }
  if (sa.type !== "service_account") return json({ error: "not_a_service_account" }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { error } = await admin.from("app_secrets").upsert({
    key: "fcm_service_account",
    value: sa,
    updated_at: new Date().toISOString(),
  });
  if (error) return json({ error: "store_failed", detail: error.message }, 500);
  return json({ ok: true, client_email: sa.client_email, project_id: sa.project_id ?? null });
});
