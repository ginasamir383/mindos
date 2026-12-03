// MINDOS notifications-dispatch (cron, every 5 minutes).
// Turns real due reminders into notifications rows, and flags tasks that have
// gone overdue. Nothing here invents data: every notification is derived from a
// reminders or tasks row that already exists.
//   reminder  a pending reminder whose fire_at has passed -> notification, reminder -> sent
//   overdue   an open task past its due_at -> one notification per task per 20h
// Respects user_settings.notification_prefs (reminders / overdue). A reminder
// for a user who turned reminders off is cancelled, not retried forever.
// Runs with the service role; callers must present the shared cron token, which
// lives only in the private cron_config table.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const OVERDUE_DEDUPE_HOURS = 20;
const MAX_OVERDUE_PER_USER = 10;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// ---------- FCM HTTP v1 (push) ----------
// The service-account JSON lives in app_secrets (service-role only). Nothing is
// invented here: if the secret is missing or Google rejects it, we report that
// and the in-app notification still exists.
type ServiceAccount = { client_email: string; private_key: string; token_uri?: string; project_id: string };

function b64url(bytes: Uint8Array) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlStr(str: string) {
  return b64url(new TextEncoder().encode(str));
}

async function mintAccessToken(sa: ServiceAccount): Promise<string> {
  const tokenUri = sa.token_uri || "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  };
  const unsigned = `${b64urlStr(JSON.stringify(header))}.${b64urlStr(JSON.stringify(claims))}`;
  const pem = sa.private_key.replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const jwt = `${unsigned}.${b64url(new Uint8Array(sig))}`;
  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${encodeURIComponent(jwt)}`,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new Error(`token_exchange_failed ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  }
  return body.access_token as string;
}

async function sendFcm(accessToken: string, projectId: string, token: string, title: string, body: string, data: Record<string, unknown>) {
  const payload = {
    message: {
      token,
      notification: { title: title.slice(0, 200), body: (body || "").slice(0, 500) },
      data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v ?? "")])),
      android: { priority: "high" },
    },
  };
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text: text.slice(0, 300) };
}

type Prefs = { reminders?: boolean; overdue?: boolean; briefing?: boolean; suggestions?: boolean };

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: cfg, error: cfgErr } = await supabase.from("cron_config").select("token").limit(1).maybeSingle();
    if (cfgErr) return json({ error: "config_read_failed", detail: cfgErr.message }, 500);
    if (!cfg?.token) return json({ error: "no_token" }, 500);
    if (req.headers.get("x-cron-secret") !== cfg.token) return json({ error: "forbidden" }, 403);

    const now = new Date();
    const nowIso = now.toISOString();
    const dedupeFrom = new Date(now.getTime() - OVERDUE_DEDUPE_HOURS * 3600 * 1000).toISOString();

    // Preferences per user (absent row = defaults on).
    const { data: settings } = await supabase.from("user_settings").select("user_id, notification_prefs");
    const prefsOf = (uid: string): Prefs => {
      const row = (settings ?? []).find((s) => s.user_id === uid);
      return ((row?.notification_prefs ?? {}) as Prefs);
    };

    // ---- due reminders ----
    const { data: dueReminders, error: remErr } = await supabase
      .from("reminders")
      .select("id,user_id,task_id,event_id,fire_at,channel")
      .eq("status", "pending")
      .lte("fire_at", nowIso)
      .order("fire_at")
      .limit(200);
    if (remErr) return json({ error: "reminders_read_failed", detail: remErr.message }, 500);

    const taskIds = [...new Set((dueReminders ?? []).map((r) => r.task_id).filter(Boolean))] as string[];
    const eventIds = [...new Set((dueReminders ?? []).map((r) => r.event_id).filter(Boolean))] as string[];
    const [{ data: remTasks }, { data: remEvents }] = await Promise.all([
      taskIds.length ? supabase.from("tasks").select("id,title,due_at").in("id", taskIds) : Promise.resolve({ data: [] }),
      eventIds.length ? supabase.from("events").select("id,title,start_at").in("id", eventIds) : Promise.resolve({ data: [] }),
    ]);
    const taskById = new Map((remTasks ?? []).map((t) => [t.id as string, t]));
    const eventById = new Map((remEvents ?? []).map((e) => [e.id as string, e]));

    const notifications: Record<string, unknown>[] = [];
    const cancelIds: string[] = [];
    const sentIds: string[] = [];

    for (const r of dueReminders ?? []) {
      const uid = r.user_id as string;
      const prefs = prefsOf(uid);
      if (prefs.reminders === false) { cancelIds.push(r.id as string); continue; }
      const task = r.task_id ? taskById.get(r.task_id as string) : null;
      const event = r.event_id ? eventById.get(r.event_id as string) : null;
      const title = event ? `⏰ ${event.title}` : task ? `⏰ ${task.title}` : "⏰ Reminder";
      const when = event ? event.start_at : task ? task.due_at : r.fire_at;
      notifications.push({
        user_id: uid,
        type: "reminder",
        title: String(title).slice(0, 200),
        body: when ? new Date(when as string).toISOString() : null,
        data: { reminder_id: r.id, task_id: r.task_id, event_id: r.event_id, fire_at: r.fire_at, key: `reminder:${r.id}` },
      });
      sentIds.push(r.id as string);
    }

    // ---- overdue tasks (deduped per task per 20h) ----
    const { data: openTasks, error: taskErr } = await supabase
      .from("tasks")
      .select("id,user_id,title,due_at,priority")
      .in("status", ["todo", "in_progress"])
      .lt("due_at", nowIso)
      .order("due_at")
      .limit(500);
    if (taskErr) return json({ error: "tasks_read_failed", detail: taskErr.message }, 500);

    const { data: recentOverdue } = await supabase
      .from("notifications")
      .select("user_id,data")
      .eq("type", "overdue")
      .gte("created_at", dedupeFrom)
      .limit(2000);
    const already = new Set(
      (recentOverdue ?? []).map((n) => `${n.user_id}|${(n.data as { task_id?: string })?.task_id ?? ""}`),
    );

    const overduePerUser = new Map<string, number>();
    for (const t of openTasks ?? []) {
      const uid = t.user_id as string;
      if (prefsOf(uid).overdue === false) continue;
      const k = `${uid}|${t.id}`;
      if (already.has(k)) continue;
      const count = overduePerUser.get(uid) ?? 0;
      if (count >= MAX_OVERDUE_PER_USER) continue;
      overduePerUser.set(uid, count + 1);
      notifications.push({
        user_id: uid,
        type: "overdue",
        title: String(t.title).slice(0, 200),
        body: String(t.due_at),
        data: { task_id: t.id, due_at: t.due_at, priority: t.priority, key: `overdue:${t.id}` },
      });
    }

    let inserted = 0;
    if (notifications.length) {
      const { data, error } = await supabase.from("notifications").insert(notifications).select("id");
      if (error) return json({ error: "insert_failed", detail: error.message }, 500);
      inserted = data?.length ?? 0;
    }
    if (sentIds.length) await supabase.from("reminders").update({ status: "sent" }).in("id", sentIds);
    if (cancelIds.length) await supabase.from("reminders").update({ status: "cancelled" }).in("id", cancelIds);


    // ---- push (FCM HTTP v1) ----
    const selftest = req.headers.get("x-selftest");
    const push: Record<string, unknown> = { configured: false, minted: false, sent: 0, failed: 0, removed: 0 };
    const { data: secretRow } = await supabase.from("app_secrets").select("value").eq("key", "fcm_service_account").maybeSingle();
    const sa = (secretRow?.value ?? null) as ServiceAccount | null;
    if (sa?.private_key && sa?.client_email && sa?.project_id) {
      push.configured = true;
      try {
        const accessToken = await mintAccessToken(sa);
        push.minted = true;
        if (selftest === "push") {
          const probe = await sendFcm(accessToken, sa.project_id, "selftest-invalid-token", "selftest", "selftest", {});
          push.selftest = { status: probe.status, accepted_auth: probe.status === 404 || probe.status === 400, detail: probe.text.slice(0, 160) };
        }
        if (inserted) {
          const { data: newRows } = await supabase.from("notifications")
            .select("id,user_id,title,body,data").order("created_at", { ascending: false }).limit(inserted);
          const uids = [...new Set((newRows ?? []).map((n) => n.user_id as string))];
          const { data: tokens } = uids.length
            ? await supabase.from("push_tokens").select("id,user_id,token").in("user_id", uids)
            : { data: [] as { id: string; user_id: string; token: string }[] };
          const byUser = new Map<string, { id: string; token: string }[]>();
          for (const t of tokens ?? []) {
            const arr = byUser.get(t.user_id as string) ?? [];
            arr.push({ id: t.id as string, token: t.token as string });
            byUser.set(t.user_id as string, arr);
          }
          const dead: string[] = [];
          for (const n of newRows ?? []) {
            for (const t of byUser.get(n.user_id as string) ?? []) {
              const r = await sendFcm(accessToken, sa.project_id, t.token, String(n.title ?? "MINDOS"), String(n.body ?? ""), (n.data ?? {}) as Record<string, unknown>);
              if (r.ok) push.sent = (push.sent as number) + 1;
              else {
                push.failed = (push.failed as number) + 1;
                if (/UNREGISTERED|INVALID_ARGUMENT|NOT_FOUND/.test(r.text)) dead.push(t.id);
              }
            }
          }
          if (dead.length) {
            await supabase.from("push_tokens").delete().in("id", dead);
            push.removed = dead.length;
          }
        }
      } catch (e) {
        push.error = String((e as Error)?.message ?? e).slice(0, 200);
      }
    }

    return json({
      ok: true,
      reminders_due: (dueReminders ?? []).length,
      reminders_sent: sentIds.length,
      reminders_cancelled: cancelIds.length,
      overdue_found: (openTasks ?? []).length,
      notifications_created: inserted,
      push,
    });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
