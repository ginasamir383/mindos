// MINDOS suggestions-engine (cron, hourly).
// Rule-based proactive suggestions from REAL data only (spec 14):
//   overload          a future day carrying 6+ open tasks
//   deadline_risk     an open task already overdue, or high/urgent due < 24h
//   stalled_goal      active goal untouched for 14+ days
//   schedule_conflict overlapping events within the next 7 days
//   time_optimization 5+ open tasks with no due date at all
// Idempotent: a pending suggestion with the same (type, payload.key) is not
// duplicated, and one dismissed within the last 7 days stays down. Runs with the service role (cron scans every user); callers
// must present the shared cron token, which lives only in the private
// cron_config table (no anon/authenticated grants) so it never leaves the DB.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const OVERLOAD_THRESHOLD = 6;
const STALLED_DAYS = 14;
const UNPLANNED_THRESHOLD = 5;

type Suggestion = { type: string; payload: Record<string, unknown> };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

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
    if (req.headers.get("x-cron-secret") !== cfg.token) {
      return json({ error: "forbidden" }, 403);
    }

    const now = new Date();
    const in24h = new Date(now.getTime() + 24 * 3600 * 1000);
    const in7d = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
    const stalledBefore = new Date(now.getTime() - STALLED_DAYS * 24 * 3600 * 1000);

    const [{ data: users }, { data: tasks }, { data: goals }, { data: events }, { data: pending }] = await Promise.all([
      supabase.from("profiles").select("id, timezone"),
      supabase.from("tasks").select("id,user_id,title,due_at,priority,status").in("status", ["todo", "in_progress"]),
      supabase.from("goals").select("id,user_id,title,progress_pct,updated_at").eq("status", "active"),
      supabase.from("events").select("id,user_id,title,start_at,end_at")
        .gte("start_at", now.toISOString()).lte("start_at", in7d.toISOString()),
      supabase.from("suggestions").select("user_id,type,payload,status,resolved_at").or("status.eq.pending,and(status.eq.dismissed,resolved_at.gt." + new Date(Date.now() - 7 * 86400000).toISOString() + ")"),
    ]);

    const exists = new Set(
      (pending ?? []).map((s) => `${s.user_id}|${s.type}|${(s.payload as { key?: string })?.key ?? ""}`),
    );

    const rows: { user_id: string; type: string; payload: Record<string, unknown> }[] = [];
    const add = (userId: string, s: Suggestion) => {
      const k = `${userId}|${s.type}|${s.payload.key ?? ""}`;
      if (!exists.has(k)) {
        exists.add(k);
        rows.push({ user_id: userId, type: s.type, payload: s.payload });
      }
    };

    for (const u of users ?? []) {
      const uid = u.id as string;
      const myTasks = (tasks ?? []).filter((t) => t.user_id === uid);
      const myGoals = (goals ?? []).filter((g) => g.user_id === uid);
      const myEvents = (events ?? []).filter((e) => e.user_id === uid)
        .sort((a, b) => String(a.start_at).localeCompare(String(b.start_at)));

      // deadline_risk: overdue, or high/urgent due within 24h (one row per task, capped).
      for (const t of myTasks) {
        if (!t.due_at) continue;
        const due = new Date(t.due_at as string);
        const overdue = due < now;
        const urgentSoon = due <= in24h && ["high", "urgent"].includes(t.priority as string);
        if (!overdue && !urgentSoon) continue;
        add(uid, {
          type: "deadline_risk",
          payload: {
            key: `task:${t.id}`, task_id: t.id, title: t.title,
            due_at: t.due_at, overdue, priority: t.priority,
          },
        });
      }

      // overload: any single calendar day with 6+ open tasks due.
      const byDay = new Map<string, number>();
      for (const t of myTasks) {
        if (!t.due_at) continue;
        const day = (t.due_at as string).slice(0, 10);
        byDay.set(day, (byDay.get(day) ?? 0) + 1);
      }
      for (const [day, count] of byDay) {
        if (count >= OVERLOAD_THRESHOLD) {
          add(uid, { type: "overload", payload: { key: `day:${day}`, date: day, count } });
        }
      }

      // stalled_goal: active goal not updated for 14+ days.
      for (const g of myGoals) {
        const updated = new Date((g.updated_at as string) ?? 0);
        if (updated < stalledBefore) {
          add(uid, {
            type: "stalled_goal",
            payload: {
              key: `goal:${g.id}`, goal_id: g.id, title: g.title,
              progress_pct: g.progress_pct,
              days_stalled: Math.floor((now.getTime() - updated.getTime()) / 86400000),
            },
          });
        }
      }

      // schedule_conflict: overlapping events in the next 7 days.
      for (let i = 0; i < myEvents.length; i++) {
        const a = myEvents[i];
        const aEnd = a.end_at ? new Date(a.end_at as string) : new Date(new Date(a.start_at as string).getTime() + 3600000);
        for (let j = i + 1; j < myEvents.length; j++) {
          const b = myEvents[j];
          const bStart = new Date(b.start_at as string);
          if (bStart >= aEnd) break;
          const bEnd = b.end_at ? new Date(b.end_at as string) : new Date(bStart.getTime() + 3600000);
          if (bEnd <= new Date(a.start_at as string)) continue;
          const key = [a.id, b.id].sort().join(":");
          add(uid, {
            type: "schedule_conflict",
            payload: {
              key: `events:${key}`, event_ids: [a.id, b.id],
              titles: [a.title, b.title], start_at: [a.start_at, b.start_at],
            },
          });
        }
      }

      // time_optimization: a backlog of unscheduled tasks.
      const unplanned = myTasks.filter((t) => !t.due_at);
      if (unplanned.length >= UNPLANNED_THRESHOLD) {
        add(uid, {
          type: "time_optimization",
          payload: { key: "unplanned", count: unplanned.length },
        });
      }
    }

    let inserted = 0;
    if (rows.length) {
      const { data, error } = await supabase.from("suggestions").insert(rows).select("id");
      if (error) return json({ error: error.message }, 500);
      inserted = data?.length ?? 0;
    }
    return json({ ok: true, users: (users ?? []).length, created: inserted, candidate: rows.length });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
