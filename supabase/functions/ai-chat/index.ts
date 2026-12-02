// MINDOS ai-chat Edge Function (Deno).
// Receives { conversation_id?, message, locale?, stream? }. Appends the user
// message, enforces the daily AI message limit (usage_counters), calls Groq
// (OpenAI-compatible), executes declared actions server-side (tasks, goals,
// events, reminders, memory search), extracts durable memories, stores the
// assistant reply. With stream:true (default) the reply streams as SSE
// (`data: {"delta":...}` lines, then one `data: {"done":true,...}`). With
// stream:false it returns one JSON body. Runs with the caller's JWT so RLS
// governs every table read/write.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MODEL = "openai/gpt-oss-120b";
const MEMORY_KINDS = ["profile", "goals", "projects", "tasks", "conversation", "knowledge"];
// Owner decision 2026-12-02: launch open and unlimited; usage is counted
// (usage_counters) for the admin dashboard and future pricing, but NO daily
// cap is enforced. Subscriptions/limits return when the owner asks.
const PRIORITIES = ["low", "medium", "high", "urgent"];
const GOAL_TYPES = ["educational", "career", "financial", "personal", "health", "social", "creative"];

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

async function groq(groqKey: string, messages: unknown[], maxTokens: number) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, temperature: 0.7, max_tokens: maxTokens, messages }),
  });
  if (!res.ok) return { error: (await res.text()).slice(0, 300), status: res.status };
  const data = await res.json();
  return { content: (data?.choices?.[0]?.message?.content ?? "") as string };
}

// Streams Groq deltas; returns the full accumulated text (or an error).
async function groqStream(groqKey: string, messages: unknown[], maxTokens: number, onDelta: (d: string) => void) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, temperature: 0.7, max_tokens: maxTokens, stream: true, messages }),
  });
  if (!res.ok || !res.body) return { error: (await res.text().catch(() => "upstream error")).slice(0, 300), status: res.status };
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let full = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") continue;
      try {
        const delta = JSON.parse(payload)?.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta) { full += delta; onDelta(delta); }
      } catch { /* partial JSON line: ignore */ }
    }
  }
  return { content: full };
}

function asIso(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

type Ctx = {
  supabase: SupabaseClient;
  groqKey: string;
  userId: string;
  convId: string;
  userMsgId: string;
  message: string;
  locale: string;
  timezone: string;
  actionsEnabled: boolean;
  memoryEnabled: boolean;
  baseMessages: unknown[];
};

// Everything after the model's first reply: action execution (with a
// search_memory second round), storing the assistant message, memory
// extraction. Returns the final reply text and saved memory keys.
async function finishChat(ctx: Ctx, firstReply: string): Promise<{ reply: string; memoriesSaved: string[] }> {
  const { supabase, groqKey, userId, convId, userMsgId, message, locale, timezone, actionsEnabled, memoryEnabled, baseMessages } = ctx;
  let reply = firstReply;

  const parseAction = (text: string): { action: Record<string, unknown> | null; text: string } => {
    const m = text.match(/ACTION:(\{[^\n]*\})/);
    if (!m) return { action: null, text };
    let action = null;
    try { action = JSON.parse(m[1]); } catch { action = null; }
    return { action, text: text.replace(m[0], "").trim() };
  };

  let parsed = parseAction(reply);
  reply = parsed.text;
  let action = parsed.action;

  // search_memory is a read: run it, then let the model answer with results.
  if (action?.action === "search_memory" && typeof action.query === "string") {
    const q = (action.query as string).trim().slice(0, 120);
    const words = q.split(/\s+/).filter((w) => w.length > 2).slice(0, 4);
    const found: { kind: string; key: string | null; content: string }[] = [];
    for (const w of words.length ? words : [q]) {
      const { data: hits } = await supabase.from("memories")
        .select("kind,key,content").eq("status", "active")
        .ilike("content", `%${w.replace(/[%_]/g, "")}%`).limit(5);
      for (const h of hits ?? []) {
        if (!found.some((f) => f.kind === h.kind && f.key === h.key && f.content === h.content)) found.push(h);
      }
    }
    await supabase.from("ai_actions").insert({
      user_id: userId, conversation_id: convId, tool_name: "search_memory",
      input: { query: q }, status: "executed",
      output: { hits: found.length }, executed_at: new Date().toISOString(),
    });
    const second = await groq(groqKey, [
      ...baseMessages,
      { role: "system", content: `Memory search results for "${q}":${found.length ? `\n${found.map((f) => `- (${f.kind}${f.key ? `/${f.key}` : ""}) ${f.content}`).join("\n")}` : " nothing found. Say so honestly; do not invent."} Answer the user's question now.` },
    ], 4096);
    if (!second.error) {
      parsed = parseAction(second.content);
      reply = parsed.text;
      action = parsed.action;
    }
  }

  // Execute a write action server-side; the model may only claim what succeeds.
  if (action && typeof action.action === "string" && action.action !== "search_memory") {
    const note = async (ok: boolean, tool: string, input: unknown, extra?: { ar: string; en: string }) => {
      await supabase.from("ai_actions").insert({
        user_id: userId, conversation_id: convId, tool_name: tool,
        input, status: ok ? "executed" : "failed",
        output: ok ? { ok: true } : { ok: false }, executed_at: new Date().toISOString(),
      });
      if (extra) reply += ok
        ? (locale === "ar" ? `\n\n✅ ${extra.ar}` : `\n\n✅ ${extra.en}`)
        : (locale === "ar"
          ? "\n\n(تعذّر تنفيذ ذلك فعليًا. لم يتغيّر شيء.)"
          : "\n\n(I couldn't actually do that — nothing was changed.)");
    };

    if (!actionsEnabled) {
      // Never leave the model's "done" claim standing when nothing was done.
      reply = locale === "ar"
        ? "إجراءات الذكاء الاصطناعي معطّلة من إعداداتك، فمقدرتش أنفّذ ده. لم يتغيّر شيء. فعّليها من صفحة الحساب لو عايزاني أنفّذ."
        : "AI actions are turned off in your settings, so I didn't do that. Nothing was changed. Turn them on in your profile if you want me to act.";
    } else if (action.action === "create_task" && typeof action.title === "string" && action.title.trim()) {
      const priority = PRIORITIES.includes(action.priority as string) ? action.priority : "medium";
      const { error: e } = await supabase.from("tasks").insert({
        user_id: userId, title: (action.title as string).trim().slice(0, 200),
        due_at: asIso(action.due_at), priority, source: "ai",
      });
      await note(!e, "create_task", action, { ar: "تمت إضافة المهمة فعلًا إلى قائمتك.", en: "Task actually added to your list." });
    } else if (action.action === "update_task" && typeof action.match === "string" && action.match.trim()) {
      const { data: matches } = await supabase.from("tasks").select("id,title,status")
        .eq("user_id", userId).in("status", ["todo", "in_progress"])
        .ilike("title", `%${(action.match as string).replace(/[%_]/g, "").slice(0, 60)}%`).limit(3);
      if (!matches || matches.length !== 1) {
        reply += locale === "ar"
          ? `\n\n(لم أجد مهمة واحدة مطابقة لـ"${action.match}" — ${matches?.length ? "وجدت أكثر من واحدة" : "لا توجد مهمة مفتوحة بهذا الاسم"}. لم يتغيّر شيء.)`
          : `\n\n(I found ${matches?.length ? `${matches.length} open tasks` : "no open task"} matching "${action.match}", so nothing was changed. Be more specific.)`;
      } else {
        const patch: Record<string, unknown> = {};
        if (typeof action.status === "string" && ["todo", "in_progress", "done", "cancelled"].includes(action.status)) patch.status = action.status;
        if (typeof action.priority === "string" && PRIORITIES.includes(action.priority)) patch.priority = action.priority;
        if (action.due_at !== undefined) patch.due_at = asIso(action.due_at);
        if (!Object.keys(patch).length) {
          reply += locale === "ar" ? "\n\n(لم يصلني أي تغيير واضح للمهمة.)" : "\n\n(No valid change was specified for the task.)";
        } else {
          patch.updated_at = new Date().toISOString();
          const { error: e } = await supabase.from("tasks").update(patch).eq("id", matches[0].id);
          await note(!e, "update_task", { ...action, task_id: matches[0].id }, { ar: `تم تحديث "${matches[0].title}" فعلًا.`, en: `"${matches[0].title}" actually updated.` });
        }
      }
    } else if (action.action === "create_goal" && typeof action.title === "string" && action.title.trim()) {
      const type = GOAL_TYPES.includes(action.type as string) ? action.type : "personal";
      const target = typeof action.target_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(action.target_date) ? action.target_date : null;
      const { error: e } = await supabase.from("goals").insert({
        user_id: userId, title: (action.title as string).trim().slice(0, 200), type, target_date: target,
      });
      await note(!e, "create_goal", action, { ar: "تمت إضافة الهدف فعلًا.", en: "Goal actually added." });
    } else if (action.action === "create_event" && typeof action.title === "string" && action.title.trim() && asIso(action.start_at)) {
      const { error: e } = await supabase.from("events").insert({
        user_id: userId, title: (action.title as string).trim().slice(0, 200),
        start_at: asIso(action.start_at), end_at: asIso(action.end_at),
        timezone,
      });
      await note(!e, "create_event", action, { ar: "تمت إضافة الموعد فعلًا.", en: "Event actually added." });
    } else if (action.action === "set_reminder" && asIso(action.fire_at)) {
      let taskId: string | null = null, eventId: string | null = null;
      if (typeof action.task_match === "string" && action.task_match.trim()) {
        const { data: m } = await supabase.from("tasks").select("id").eq("user_id", userId)
          .ilike("title", `%${(action.task_match as string).replace(/[%_]/g, "").slice(0, 60)}%`).limit(1);
        taskId = m?.[0]?.id ?? null;
      } else if (typeof action.event_match === "string" && action.event_match.trim()) {
        const { data: m } = await supabase.from("events").select("id").eq("user_id", userId)
          .ilike("title", `%${(action.event_match as string).replace(/[%_]/g, "").slice(0, 60)}%`).limit(1);
        eventId = m?.[0]?.id ?? null;
      }
      if (!taskId && !eventId) {
        reply += locale === "ar" ? "\n\n(لم أجد المهمة أو الموعد المطلوب للتذكير به. لم يتغيّر شيء.)" : "\n\n(I couldn't find the task or event to attach that reminder to. Nothing was changed.)";
      } else {
        const { error: e } = await supabase.from("reminders").insert({
          user_id: userId, task_id: taskId, event_id: eventId, fire_at: asIso(action.fire_at),
        });
        await note(!e, "set_reminder", action, { ar: "تم ضبط التذكير فعلًا.", en: "Reminder actually set." });
      }
    } else if (action.action === "split_project" && typeof action.name === "string" && action.name.trim() && Array.isArray(action.phases)) {
      const phases = (action.phases as { title?: unknown; tasks?: unknown }[])
        .filter((p) => p && typeof p.title === "string" && (p.title as string).trim())
        .slice(0, 10) as { title: string; tasks?: { title?: unknown; due_date?: unknown }[] }[];
      if (!phases.length) {
        reply += locale === "ar" ? "\n\n(لم تصلني مراحل صالحة للمشروع. لم يتغيّر شيء.)" : "\n\n(No valid phases came through for the project. Nothing was changed.)";
      } else {
        const deadline = typeof action.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(action.deadline as string) ? action.deadline : null;
        const { data: proj, error: pe } = await supabase.from("projects").insert({
          user_id: userId, name: (action.name as string).trim().slice(0, 200),
          final_goal: typeof action.final_goal === "string" ? (action.final_goal as string).trim().slice(0, 500) : null,
          deadline,
        }).select("id").single();
        if (pe || !proj) {
          await note(false, "split_project", action, { ar: "تعذّر إنشاء المشروع.", en: "Could not create the project." });
        } else {
          const phaseRows = phases.map((p, i) => ({ user_id: userId, project_id: proj.id, title: p.title.trim().slice(0, 200), sort_order: i }));
          const { data: insertedPhases, error: phe } = await supabase.from("project_phases").insert(phaseRows).select("id");
          let taskCount = 0;
          if (!phe && insertedPhases) {
            const taskRows: Record<string, unknown>[] = [];
            for (const p of phases) {
              const tasks = Array.isArray(p.tasks) ? p.tasks.slice(0, 12) : [];
              for (const t of tasks) {
                if (!t || typeof t.title !== "string" || !t.title.trim()) continue;
                const due = typeof t.due_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.due_date) ? `${t.due_date}T12:00:00Z` : null;
                taskRows.push({ user_id: userId, project_id: proj.id, title: t.title.trim().slice(0, 200), due_at: due, priority: "medium", source: "ai" });
              }
            }
            if (taskRows.length) {
              const { error: te } = await supabase.from("tasks").insert(taskRows);
              if (!te) taskCount = taskRows.length;
            }
          }
          const nPhases = insertedPhases?.length ?? 0;
          await note(nPhases === phases.length, "split_project", { ...action, project_id: proj.id }, {
            ar: `تم إنشاء المشروع فعلًا: ${nPhases} مراحل و ${taskCount} مهمة موزعة على الأيام.`,
            en: `Project actually created: ${nPhases} phases and ${taskCount} tasks spread across the days.`,
          });
        }
      }
    } else {
      reply += locale === "ar" ? "\n\n(هذا النوع من الإجراء غير مدعوم بعد.)" : "\n\n(That action type isn't supported yet.)";
    }
  }

  await supabase.from("messages").insert({
    conversation_id: convId,
    user_id: userId,
    role: "assistant",
    content: reply,
  });

  // Memory extraction: pull durable facts from the USER's message only.
  const memoriesSaved: string[] = [];
  if (memoryEnabled) {
    const extract = await groq(groqKey, [
      { role: "system", content:
        `Extract durable facts worth remembering about the user from the USER's message below. ` +
        `Return ONLY a JSON array (possibly empty) of {"kind":"profile|goals|projects|tasks|conversation|knowledge","key":"short-snake-key","content":"one sentence"}. ` +
        `Only stable facts: preferences, personal details, stated goals, project facts, standing knowledge. ` +
        `Never store: transient requests, task contents themselves (they live in tasks), greetings, or anything the user asked you NOT to remember. ` +
        `Never store sensitive data (health details, religion, political views, financial account details, credentials) unless the user explicitly says "remember this". ` +
        `No markdown, no commentary — JSON array only.` },
      { role: "user", content: message },
    ], 1024);
    if (!extract.error) {
      try {
        const raw = extract.content.trim().replace(/^```json?\s*/i, "").replace(/```\s*$/, "");
        const facts = JSON.parse(raw.slice(raw.indexOf("["), raw.lastIndexOf("]") + 1));
        if (Array.isArray(facts)) {
          for (const f of facts.slice(0, 5)) {
            if (!f || !MEMORY_KINDS.includes(f.kind) || typeof f.content !== "string" || !f.content.trim()) continue;
            const key = typeof f.key === "string" && f.key.trim() ? f.key.trim().slice(0, 60) : null;
            if (key) {
              await supabase.from("memories")
                .update({ status: "superseded" })
                .eq("kind", f.kind).eq("key", key).eq("status", "active");
            }
            const { error: memErr } = await supabase.from("memories").insert({
              user_id: userId, kind: f.kind, key,
              content: f.content.trim().slice(0, 500),
              source_message_id: userMsgId,
            });
            if (!memErr) memoriesSaved.push(`${f.kind}${key ? `/${key}` : ""}`);
          }
        }
      } catch { /* extraction parse failure: skip silently */ }
    }
  }

  return { reply, memoriesSaved };
}

// Shared setup for both response paths. Returns an error Response or the context.
async function setup(req: Request): Promise<{ error?: Response; ctx?: Ctx & { stream: boolean; anonKey: string } }> {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } }
  );

  const { data: { user }, error: userErr } = await supabase.auth.getUser();
  if (userErr || !user) return { error: json({ error: "unauthorized" }, 401) };

  const groqKey = Deno.env.get("GROQ_API_KEY");
  if (!groqKey) return { error: json({ error: "ai_not_configured" }, 500) };

  const body = await req.json();
  const message = (body?.message ?? "").toString().trim();
  const locale = body?.locale === "ar" ? "ar" : "en";
  const stream = body?.stream !== false;
  let convId: string | null = body?.conversation_id ?? null;
  if (!message) return { error: json({ error: "message_required" }, 400) };

  // --- Rate limit: free tier daily AI message cap (usage_counters) ---
  const period = new Date().toISOString().slice(0, 10); // UTC day
  const { data: counter } = await supabase.from("usage_counters")
    .select("ai_messages").eq("user_id", user.id).eq("period", period).maybeSingle();
  const used = counter?.ai_messages ?? 0;

  if (!convId) {
    const { data: conv, error } = await supabase
      .from("conversations")
      .insert({ user_id: user.id, title: message.slice(0, 60) })
      .select("id")
      .single();
    if (error) return { error: json({ error: "conversation_create_failed", detail: error.message }, 500) };
    convId = conv.id;
  }

  const { data: userMsg, error: insErr } = await supabase.from("messages").insert({
    conversation_id: convId,
    user_id: user.id,
    role: "user",
    content: message,
  }).select("id").single();
  if (insErr) return { error: json({ error: "message_insert_failed", detail: insErr.message }, 500) };

  // Count this message (best-effort; a lost increment is acceptable).
  await supabase.from("usage_counters").upsert({
    user_id: user.id, period, ai_messages: used + 1,
  }, { onConflict: "user_id,period" });

  const [{ data: history }, { data: profile }, { data: openTasks }, { data: settings }, { data: memories }, { data: goals }, { data: events }] = await Promise.all([
    supabase.from("messages").select("role,content").eq("conversation_id", convId)
      .order("created_at", { ascending: true }).limit(20),
    supabase.from("profiles").select("display_name,timezone,language").eq("id", user.id).single(),
    supabase.from("tasks").select("title,status,priority,due_at")
      .in("status", ["todo", "in_progress"]).order("due_at", { nullsFirst: false }).limit(10),
    supabase.from("user_settings").select("memory_enabled,ai_actions_enabled").eq("user_id", user.id).maybeSingle(),
    supabase.from("memories").select("kind,key,content").eq("status", "active")
      .order("updated_at", { ascending: false }).limit(15),
    supabase.from("goals").select("title,type,status,progress_pct,target_date")
      .eq("status", "active").limit(10),
    supabase.from("events").select("title,start_at,end_at")
      .gte("start_at", new Date(Date.now() - 86400000).toISOString())
      .order("start_at").limit(10),
  ]);

  const memoryEnabled = settings?.memory_enabled ?? true;
  const actionsEnabled = settings?.ai_actions_enabled ?? true;
  const timezone = profile?.timezone ?? "Africa/Cairo";

  const name = profile?.display_name ?? "the user";
  const taskLines = (openTasks ?? []).map((t) =>
    `- [${t.priority}] ${t.title}${t.due_at ? ` (due ${t.due_at})` : ""}`
  ).join("\n");
  const goalLines = (goals ?? []).map((g) =>
    `- ${g.title} (${g.type}, ${g.progress_pct}%${g.target_date ? `, target ${g.target_date}` : ""})`
  ).join("\n");
  const eventLines = (events ?? []).map((e) =>
    `- ${e.title} (${e.start_at}${e.end_at ? ` -> ${e.end_at}` : ""})`
  ).join("\n");
  const memoryLines = memoryEnabled
    ? (memories ?? []).map((m) => `- (${m.kind}${m.key ? `/${m.key}` : ""}) ${m.content}`).join("\n")
    : "";
  const system = [
    `You are MINDOS, ${name}'s personal AI: a sharp, warm chief of staff inside their life-operating-system app.`,
    `Reply in ${locale === "ar" ? "Arabic" : "English"}. Be concise and practical. Use short paragraphs or bullet points when listing.`,
    `When the user asks about their tasks, goals, events or plans, use the live data below; never invent any.`,
    `When the user explicitly asks you to make a change, include exactly one ACTION line in your reply and then confirm it in prose. The system executes that line; never claim a change without emitting its ACTION line, and never emit more than one per reply. Available actions:`,
    `ACTION:{"action":"create_task","title":"...","due_at":"<ISO8601 or null>","priority":"low|medium|high|urgent"}`,
    `ACTION:{"action":"update_task","match":"<words from the task title>","status":"todo|in_progress|done|cancelled","priority":"low|medium|high|urgent","due_at":"<ISO8601 or null>"} (include only fields to change)`,
    `ACTION:{"action":"create_goal","title":"...","type":"educational|career|financial|personal|health|social|creative","target_date":"<YYYY-MM-DD or null>"}`,
    `ACTION:{"action":"create_event","title":"...","start_at":"<ISO8601>","end_at":"<ISO8601 or null>"}`,
    `ACTION:{"action":"set_reminder","task_match":"<words from task title>","event_match":"<words from event title>","fire_at":"<ISO8601>"} (one of task_match/event_match)`,
    `ACTION:{"action":"split_project","name":"...","final_goal":"<... or null>","deadline":"<YYYY-MM-DD or null>","phases":[{"title":"...","tasks":[{"title":"...","due_date":"<YYYY-MM-DD>"}]}]} - creates a real project with phases and dated tasks. Use when the user wants a project broken down or planned over days/weeks. Distribute tasks realistically: a few per day, phases in order, nothing after the deadline.`,
    `If you need to look something up in long-term memory that is not listed below, reply with ONLY this line and nothing else: ACTION:{"action":"search_memory","query":"<search words>"} - the system will run the search and you will answer in a second turn.`,
    `For anything else (deleting, editing goals, sending messages), say you cannot do that yet.`,
    `Current open tasks (live from the database):${taskLines ? `\n${taskLines}` : " none"}`,
    `Active goals (live):${goalLines ? `\n${goalLines}` : " none"}`,
    `Upcoming events (live):${eventLines ? `\n${eventLines}` : " none"}`,
    memoryLines ? `What you remember about the user (durable memories):\n${memoryLines}` : "",
    `The user's timezone is ${timezone}; interpret relative dates/times in that timezone and emit all ACTION timestamps as ISO8601 UTC.`,
  ].filter(Boolean).join("\n");

  const baseMessages = [
    { role: "system", content: system },
    ...(history ?? [])
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ role: m.role, content: m.content })),
  ];

  return {
    ctx: {
      supabase, groqKey, userId: user.id, convId, userMsgId: userMsg.id,
      message, locale, timezone, actionsEnabled, memoryEnabled, baseMessages, stream,
      anonKey: Deno.env.get("SUPABASE_ANON_KEY")!,
    },
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { error, ctx } = await setup(req);
    if (error) return error;

    if (!ctx!.stream) {
      const chat = await groq(ctx!.groqKey, ctx!.baseMessages, 4096);
      if (chat.error) return json({ error: "ai_upstream_error", status: chat.status, detail: chat.error }, 502);
      const out = await finishChat(ctx!, chat.content);
      return json({ conversation_id: ctx!.convId, reply: out.reply, memories_saved: out.memoriesSaved });
    }

    const c = ctx!;
    const encoder = new TextEncoder();
    const sse = new ReadableStream({
      async start(controller) {
        const send = (obj: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        try {
          const first = await groqStream(c.groqKey, c.baseMessages, 4096, (d) => send({ delta: d }));
          if (first.error) {
            send({ error: "ai_upstream_error", status: first.status, detail: first.error });
          } else {
            const out = await finishChat(c, first.content);
            send({ done: true, conversation_id: c.convId, reply: out.reply, memories_saved: out.memoriesSaved });
          }
        } catch (e) {
          send({ error: "internal", detail: String((e as Error)?.message ?? e) });
        }
        controller.close();
      },
    });
    return new Response(sse, {
      headers: { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
    });
  } catch (e) {
    return json({ error: "internal", detail: String((e as Error)?.message ?? e) }, 500);
  }
});
