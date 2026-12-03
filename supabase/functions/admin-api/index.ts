// Admin API for the MINDOS control panel.
//
// Every request is authorised server-side: the caller's JWT is resolved to a
// user, that user must be present in public.admin_users, and only then does the
// function touch anything with the service-role client. The browser never holds
// a service key and cannot reach these reads or writes any other way.
//
// Actions
//   stats        counts for the dashboard cards
//   users        user list with plan and today's usage
//   plans        plan list (price + limits)
//   update_plan  change a plan's name, price, features or limits
//   set_plan     move a user onto a plan (no payment provider involved)
//   provider     current AI provider/model settings + the allowed choices
//   update_provider  change the provider/model the assistant uses

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

type Ctx = { admin: SupabaseClient; callerId: string };

async function authorise(req: Request): Promise<{ error?: Response; ctx?: Ctx }> {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !anonKey) return { error: json({ error: "not_configured" }, 500) };

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return { error: json({ error: "unauthorized" }, 401) };

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userErr } = await caller.auth.getUser();
  if (userErr || !userData.user) return { error: json({ error: "unauthorized" }, 401) };

  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data: row, error: rowErr } = await admin
    .from("admin_users")
    .select("user_id, role")
    .eq("user_id", userData.user.id)
    .maybeSingle();
  if (rowErr) return { error: json({ error: "admin_check_failed", detail: rowErr.message }, 500) };
  if (!row) return { error: json({ error: "forbidden" }, 403) };

  return { ctx: { admin, callerId: userData.user.id } };
}

async function stats(admin: SupabaseClient) {
  const today = new Date().toISOString().slice(0, 10);
  const dayAgo = new Date(Date.now() - 86400000).toISOString();

  const [profiles, subs, usage, actions, suggestions, notifications, tasks, errors] = await Promise.all([
    admin.from("profiles").select("id", { count: "exact", head: true }),
    admin.from("subscriptions").select("plan_id, status"),
    admin.from("usage_counters").select("ai_messages, voice_seconds").eq("period", today),
    admin.from("ai_actions").select("id", { count: "exact", head: true }),
    admin.from("suggestions").select("id", { count: "exact", head: true }).eq("status", "pending"),
    admin.from("notifications").select("id", { count: "exact", head: true }).gte("created_at", dayAgo),
    admin.from("tasks").select("id", { count: "exact", head: true }),
    admin.from("ai_actions").select("id", { count: "exact", head: true }).eq("status", "failed"),
  ]);

  const byPlan: Record<string, number> = {};
  for (const s of subs.data ?? []) {
    if (s.status !== "active") continue;
    const p = (s.plan_id as string) ?? "free";
    byPlan[p] = (byPlan[p] ?? 0) + 1;
  }
  const aiToday = (usage.data ?? []).reduce((n, r) => n + (r.ai_messages as number ?? 0), 0);
  const voiceToday = (usage.data ?? []).reduce((n, r) => n + (r.voice_seconds as number ?? 0), 0);

  return {
    users: profiles.count ?? 0,
    tasks: tasks.count ?? 0,
    active_subs: Object.values(byPlan).reduce((a, b) => a + b, 0),
    by_plan: byPlan,
    ai_messages_today: aiToday,
    voice_seconds_today: voiceToday,
    actions_total: actions.count ?? 0,
    actions_failed: errors.count ?? 0,
    pending_suggestions: suggestions.count ?? 0,
    notifications_24h: notifications.count ?? 0,
    for_date: today,
  };
}

async function users(admin: SupabaseClient) {
  const today = new Date().toISOString().slice(0, 10);
  const { data: list, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  if (error) return { error: error.message, users: [] };

  const ids = (list?.users ?? []).map((u) => u.id);
  const [{ data: profiles }, { data: subs }, { data: usage }, { data: admins }] = await Promise.all([
    admin.from("profiles").select("id, display_name, language, timezone, created_at").in("id", ids),
    admin.from("subscriptions").select("user_id, plan_id, status").in("user_id", ids),
    admin.from("usage_counters").select("user_id, ai_messages, voice_seconds").eq("period", today).in("user_id", ids),
    admin.from("admin_users").select("user_id, role").in("user_id", ids),
  ]);

  const profMap = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  const subMap = new Map((subs ?? []).filter((s) => s.status === "active").map((s) => [s.user_id as string, s.plan_id as string]));
  const useMap = new Map((usage ?? []).map((u) => [u.user_id as string, u]));
  const adminMap = new Map((admins ?? []).map((a) => [a.user_id as string, a.role as string]));

  return {
    users: (list?.users ?? []).map((u) => {
      const p = profMap.get(u.id);
      const use = useMap.get(u.id);
      return {
        id: u.id,
        email: u.email ?? "",
        display_name: (p?.display_name as string) ?? "",
        language: (p?.language as string) ?? "ar",
        timezone: (p?.timezone as string) ?? "",
        created_at: u.created_at,
        last_sign_in_at: u.last_sign_in_at ?? null,
        plan_id: subMap.get(u.id) ?? "free",
        ai_messages_today: (use?.ai_messages as number) ?? 0,
        voice_seconds_today: (use?.voice_seconds as number) ?? 0,
        role: adminMap.get(u.id) ?? null,
      };
    }),
  };
}

async function plans(admin: SupabaseClient) {
  const { data, error } = await admin.from("plans").select("id, name, price_cents, currency, interval, features, limits").order("price_cents");
  if (error) return { error: error.message, plans: [] };
  return { plans: data ?? [] };
}

async function updatePlan(admin: SupabaseClient, body: Record<string, unknown>) {
  const id = String(body.id ?? "");
  if (!id) return { error: "plan_id_required" };
  const patch: Record<string, unknown> = {};
  if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim().slice(0, 40);
  if (Number.isFinite(Number(body.price_cents))) {
    const cents = Math.round(Number(body.price_cents));
    if (cents < 0 || cents > 1000000) return { error: "price_out_of_range" };
    patch.price_cents = cents;
  }
  if (body.features && typeof body.features === "object") patch.features = body.features;
  if (body.limits && typeof body.limits === "object") patch.limits = body.limits;
  if (!Object.keys(patch).length) return { error: "nothing_to_update" };

  const { data, error } = await admin.from("plans").update(patch).eq("id", id).select("id, name, price_cents, currency, interval, features, limits").maybeSingle();
  if (error) return { error: error.message };
  return { plan: data };
}

async function setPlan(admin: SupabaseClient, body: Record<string, unknown>) {
  const userId = String(body.user_id ?? "");
  const planId = String(body.plan_id ?? "");
  if (!userId || !planId) return { error: "user_id_and_plan_required" };

  const { data: existing } = await admin.from("subscriptions").select("id").eq("user_id", userId).eq("status", "active").maybeSingle();
  if (existing?.id) {
    const { error } = await admin.from("subscriptions").update({ plan_id: planId, updated_at: new Date().toISOString() }).eq("id", existing.id);
    if (error) return { error: error.message };
  } else {
    const { error } = await admin.from("subscriptions").insert({ user_id: userId, plan_id: planId, status: "active" });
    if (error) return { error: error.message };
  }
  return { ok: true, user_id: userId, plan_id: planId };
}

// Which model the assistant runs on. Changing this writes app_config rows that
// ai-chat reads on every request, so no redeploy is needed. Only models this
// backend actually knows how to call are allowed: a typo here would otherwise
// break every chat for every user.
const PROVIDERS = ["groq"];
// Fallback only, used when the provider's model list cannot be fetched. The
// live list is what the panel shows and what update_provider validates against,
// because a model that does not exist on this account would break every chat.
const FALLBACK_MODELS = ["openai/gpt-oss-120b"];
// Families that are not chat models: speech, embeddings, safety guards.
const NON_CHAT = ["whisper", "tts", "orpheus", "guard", "embed", "moderation"];

async function groqModels(): Promise<{ models: string[]; source: string }> {
  const key = Deno.env.get("GROQ_API_KEY");
  if (!key) return { models: FALLBACK_MODELS, source: "fallback_no_key" };
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!res.ok) return { models: FALLBACK_MODELS, source: `fallback_${res.status}` };
    const body = await res.json() as { data?: Array<{ id?: string }> };
    const ids = (body.data ?? [])
      .map((m) => String(m.id ?? ""))
      .filter((id) => id && !NON_CHAT.some((bad) => id.toLowerCase().includes(bad)));
    if (!ids.length) return { models: FALLBACK_MODELS, source: "fallback_empty" };
    return { models: ids.sort(), source: "provider" };
  } catch {
    return { models: FALLBACK_MODELS, source: "fallback_error" };
  }
}

async function provider(admin: SupabaseClient) {
  const { data, error } = await admin.from("app_config").select("key, value").in("key", ["ai_provider", "ai_model"]);
  if (error) return { error: error.message };
  const map = new Map((data ?? []).map((r) => [r.key as string, r.value]));
  const live = await groqModels();
  return {
    provider: (map.get("ai_provider") as string) ?? "groq",
    model: (map.get("ai_model") as string) ?? "openai/gpt-oss-120b",
    providers: PROVIDERS,
    models: live.models,
    models_source: live.source,
    // Never the key itself: only whether the provider is configured at all.
    key_configured: Boolean(Deno.env.get("GROQ_API_KEY")),
  };
}

async function updateProvider(admin: SupabaseClient, body: Record<string, unknown>) {
  const prov = String(body.provider ?? "").trim();
  const model = String(body.model ?? "").trim();
  if (!PROVIDERS.includes(prov)) return { error: "unknown_provider", allowed: PROVIDERS };
  const live = await groqModels();
  if (!live.models.includes(model)) return { error: "unknown_model", allowed: live.models };
  const now = new Date().toISOString();
  let res = await admin.from("app_config").upsert([
    { key: "ai_provider", value: prov, updated_at: now },
    { key: "ai_model", value: model, updated_at: now },
  ], { onConflict: "key" });
  // app_config may not carry an updated_at column; retry without it rather than
  // failing the save.
  if (res.error && /updated_at/i.test(res.error.message)) {
    res = await admin.from("app_config").upsert([
      { key: "ai_provider", value: prov },
      { key: "ai_model", value: model },
    ], { onConflict: "key" });
  }
  if (res.error) return { error: res.error.message };
  return { ok: true, provider: prov, model };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const auth = await authorise(req);
    if (auth.error) return auth.error;
    const { admin, callerId } = auth.ctx!;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action ?? "");

    switch (action) {
      case "stats":
        return json({ stats: await stats(admin) });
      case "users":
        return json(await users(admin));
      case "plans":
        return json(await plans(admin));
      case "update_plan":
        return json(await updatePlan(admin, body));
      case "set_plan":
        return json(await setPlan(admin, body));
      case "provider":
        return json(await provider(admin));
      case "update_provider":
        return json(await updateProvider(admin, body));
      case "whoami":
        return json({ user_id: callerId, admin: true });
      default:
        return json({ error: "unknown_action" }, 400);
    }
  } catch (e) {
    return json({ error: "internal", detail: String((e as Error)?.message ?? e) }, 500);
  }
});
