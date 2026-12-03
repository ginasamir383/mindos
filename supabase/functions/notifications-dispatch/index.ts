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

    return json({
      ok: true,
      reminders_due: (dueReminders ?? []).length,
      reminders_sent: sentIds.length,
      reminders_cancelled: cancelIds.length,
      overdue_found: (openTasks ?? []).length,
      notifications_created: inserted,
    });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
