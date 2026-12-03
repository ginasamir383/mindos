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
// Default model. The admin panel can override this at runtime through
// app_config.ai_model (see provider settings in admin-api); the model actually
// used for a request is reported back in the response as `model`.
const DEFAULT_MODEL = "openai/gpt-oss-120b";
const SUPPORTED_PROVIDERS = ["groq"];
const MEMORY_KINDS = ["profile", "goals", "projects", "tasks", "conversation", "knowledge"];
// Owner decision 2026-12-02: launch open and unlimited; usage is counted
// (usage_counters) for the admin dashboard and future pricing, but NO daily
// cap is enforced. Subscriptions/limits return when the owner asks.
const PRIORITIES = ["low", "medium", "high", "urgent"];
const GOAL_TYPES = ["educational", "career", "financial", "personal", "health", "social", "creative"];
// Confirm-before-act (spec: sensitive actions need the user's yes first).
// These actions are parked in ai_actions (status pending_approval) and only
// executed after an explicit confirmation message.
const CONFIRM_ACTIONS = ["update_task", "split_project"];

// Classify a short reply as a confirmation, a rejection, or neither.
// Deterministic on purpose: action execution never depends on the model's
// reading of the user's answer.
function confirmIntent(raw: string): "confirm" | "cancel" | null {
  const t = raw.toLowerCase().trim()
    .replace(/[\u064B-\u0652\u0670]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length > 40) return null;
  const has = (w: string) => t === w || t.startsWith(w + " ") || t.endsWith(" " + w) || t.includes(" " + w + " ");
  const cancels = ["no", "nope", "cancel", "stop", "dont", "never mind", "forget it", "لا", "الغاء", "الغي", "بلاش", "متعملش", "استني", "كنسل"];
  const confirms = ["yes", "yeah", "yep", "ok", "okay", "sure", "confirm", "go ahead", "do it", "تمام", "نعم", "ايوه", "اوكي", "اكيد", "ماشي", "يلا", "نفذ", "نفذي", "اكد", "اكدي", "موافق", "موافقه"];
  if (cancels.some(has)) return "cancel";
  if (confirms.some(has)) return "confirm";
  return null;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

async function groq(groqKey: string, messages: unknown[], maxTokens: number, model: string = DEFAULT_MODEL) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, temperature: 0.7, max_tokens: maxTokens, messages }),
  });
  if (!res.ok) return { error: (await res.text()).slice(0, 300), status: res.status };
  const data = await res.json();
  return { content: (data?.choices?.[0]?.message?.content ?? "") as string };
}

// Streams Groq deltas; returns the full accumulated text (or an error).
async function groqStream(groqKey: string, messages: unknown[], maxTokens: number, onDelta: (d: string) => void, model: string = DEFAULT_MODEL) {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, temperature: 0.7, max_tokens: maxTokens, stream: true, messages }),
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
  model: string;
  userId: string;
  convId: string;
  userMsgId: string;
  message: string;
  locale: string;
  timezone: string;
  actionsEnabled: boolean;
  memoryEnabled: boolean;
  baseMessages: unknown[];
  forcedAction: Record<string, unknown> | null;
  pendingId: string | null;
  pendingCancelled: boolean;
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

  const forced = !!ctx.forcedAction;
  let parsed = parseAction(reply);
  let action = parsed.action;
  if (forced) {
    // Confirmed parked action: no model text, just an honest execution report.
    reply = locale === "ar" ? "نفّذت اللي أكدتِ عليه." : "Done, as you confirmed.";
    action = ctx.forcedAction;
  } else {
    reply = parsed.text;
  }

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
    ], 4096, ctx.model);
    if (!second.error) {
      parsed = parseAction(second.content);
      reply = parsed.text;
      action = parsed.action;
    }
  }

  // Execute a write action server-side; the model may only claim what succeeds.
  if (action && typeof action.action === "string" && action.action !== "search_memory") {
    const note = async (ok: boolean, tool: string, input: unknown, extra?: { ar: string; en: string }) => {
      if (ctx.pendingId && tool === (ctx.forcedAction as { action?: unknown } | null)?.action) {
        // The parked row IS the audit record for this execution: update it.
        await supabase.from("ai_actions").update({
          status: ok ? "executed" : "failed",
          output: ok ? { ok: true } : { ok: false }, executed_at: new Date().toISOString(),
        }).eq("id", ctx.pendingId);
      } else {
        await supabase.from("ai_actions").insert({
          user_id: userId, conversation_id: convId, tool_name: tool,
          input, status: ok ? "executed" : "failed",
          output: ok ? { ok: true } : { ok: false }, executed_at: new Date().toISOString(),
        });
      }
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
    } else if (!forced && CONFIRM_ACTIONS.includes(action.action as string)) {
      // Confirm-before-act: validate now, park the resolved action in
      // ai_actions (pending_approval), and ask the user for an explicit yes.
      // The model's prose is replaced so nothing claims success prematurely.
      const park = async (resolved: Record<string, unknown>, askAr: string, askEn: string) => {
        const { error: pe } = await supabase.from("ai_actions").insert({
          user_id: userId, conversation_id: convId, tool_name: String(resolved.action),
          input: resolved, status: "pending_approval",
          output: { ask_ar: askAr, ask_en: askEn },
        });
        reply = pe
          ? (locale === "ar" ? "(تعذّر تجهيز التأكيد. لم يتغيّر شيء.)" : "(Could not prepare the confirmation. Nothing was changed.)")
          : (locale === "ar" ? askAr : askEn);
      };
      if (action.action === "update_task") {
        const { data: matches } = await supabase.from("tasks").select("id,title,status")
          .eq("user_id", userId).in("status", ["todo", "in_progress"])
          .ilike("title", `%${String(action.match ?? "").replace(/[%_]/g, "").slice(0, 60)}%`).limit(3);
        if (!matches || matches.length !== 1) {
          reply += locale === "ar"
            ? `\n\n(لم أجد مهمة واحدة مطابقة لـ"${action.match}" — ${matches?.length ? "وجدت أكثر من واحدة" : "لا توجد مهمة مفتوحة بهذا الاسم"}. لم يتغيّر شيء.)`
            : `\n\n(I found ${matches?.length ? `${matches.length} open tasks` : "no open task"} matching "${action.match}", so nothing was changed. Be more specific.)`;
        } else {
          const changesEn: string[] = [];
          const changesAr: string[] = [];
          const STATUS_AR: Record<string, string> = { todo: "قائمة", in_progress: "جارية", done: "مكتملة", cancelled: "ملغاة" };
          if (typeof action.status === "string") { changesEn.push(`status -> ${action.status}`); changesAr.push(`الحالة -> ${STATUS_AR[action.status] ?? action.status}`); }
          if (typeof action.priority === "string") { changesEn.push(`priority -> ${action.priority}`); changesAr.push(`الأولوية -> ${action.priority}`); }
          if (action.due_at !== undefined) { changesEn.push(`due -> ${action.due_at}`); changesAr.push(`الموعد -> ${action.due_at}`); }
          if (!changesEn.length) {
            reply += locale === "ar" ? "\n\n(لم يصلني أي تغيير واضح للمهمة.)" : "\n\n(No valid change was specified for the task.)";
          } else {
            await park(
              { ...action, task_id: matches[0].id },
              `قبل ما أنفّذ: تحديث مهمة "${matches[0].title}" (${changesAr.join("، ")}). ردّي بـ"تمام" للتأكيد أو "لا" للإلغاء.`,
              `Before I do it: update task "${matches[0].title}" (${changesEn.join(", ")}). Reply "yes" to confirm or "no" to cancel.`
            );
          }
        }
      } else {
        // split_project
        const phases = (Array.isArray(action.phases) ? action.phases as { title?: unknown; tasks?: unknown }[] : [])
          .filter((p) => p && typeof p.title === "string" && (p.title as string).trim())
          .slice(0, 10);
        if (!phases.length || typeof action.name !== "string" || !action.name.trim()) {
          reply += locale === "ar" ? "\n\n(لم تصلني مراحل صالحة للمشروع. لم يتغيّر شيء.)" : "\n\n(No valid phases came through for the project. Nothing was changed.)";
        } else {
          const taskCount = phases.reduce((n, p) => n + (Array.isArray(p.tasks) ? p.tasks.filter((t) => t && typeof (t as { title?: unknown }).title === "string").length : 0), 0);
          const phaseList = phases.map((p, i) => `${i + 1}. ${String(p.title).trim()}`);
          await park(
            action,
            `هجهّز مشروع "${action.name}": ${phases.length} مراحل (${phaseList.join("، ")}) و ${taskCount} مهمة موزعة عليها. ردّي بـ"تمام" للتأكيد أو "لا" للإلغاء.`,
            `I'll set up project "${action.name}": ${phases.length} phases (${phaseList.join(", ")}) and ${taskCount} tasks across them. Reply "yes" to confirm or "no" to cancel.`
          );
        }
      }
    } else if (action.action === "create_task" && typeof action.title === "string" && action.title.trim()) {
      const priority = PRIORITIES.includes(action.priority as string) ? action.priority : "medium";
      const { error: e } = await supabase.from("tasks").insert({
        user_id: userId, title: (action.title as string).trim().slice(0, 200),
        due_at: asIso(action.due_at), priority, source: "ai",
      });
      await note(!e, "create_task", action, { ar: "تمت إضافة المهمة فعلًا إلى قائمتك.", en: "Task actually added to your list." });
    } else if (action.action === "update_task" && ((typeof action.match === "string" && action.match.trim()) || typeof action.task_id === "string")) {
      // Forced (confirmed) actions carry task_id resolved at parking time.
      let task: { id: string; title: string } | null = null;
      let matchCount = 0;
      if (typeof action.task_id === "string") {
        const { data: t } = await supabase.from("tasks").select("id,title")
          .eq("id", action.task_id).eq("user_id", userId).maybeSingle();
        task = t ?? null;
      } else {
        const { data: matches } = await supabase.from("tasks").select("id,title,status")
          .eq("user_id", userId).in("status", ["todo", "in_progress"])
          .ilike("title", `%${(action.match as string).replace(/[%_]/g, "").slice(0, 60)}%`).limit(3);
        matchCount = matches?.length ?? 0;
        if (matches && matches.length === 1) task = matches[0];
      }
      if (!task) {
        // The task vanished or changed between parking and confirmation: close the parked row.
        if (ctx.pendingId) {
          await supabase.from("ai_actions").update({ status: "failed", output: { ok: false, reason: "task_not_found" }, executed_at: new Date().toISOString() }).eq("id", ctx.pendingId);
        }
        reply += locale === "ar"
          ? `\n\n(لم أجد مهمة واحدة مطابقة${typeof action.match === "string" ? ` لـ"${action.match}"` : ""} — ${matchCount > 1 ? "وجدت أكثر من واحدة" : "لا توجد مهمة مفتوحة بهذا الاسم"}. لم يتغيّر شيء.)`
          : `\n\n(I found ${matchCount > 1 ? `${matchCount} open tasks` : "no open task"} matching${typeof action.match === "string" ? ` "${action.match}"` : " that task"}, so nothing was changed.${matchCount > 1 ? " Be more specific." : ""})`;
      } else {
        const patch: Record<string, unknown> = {};
        if (typeof action.status === "string" && ["todo", "in_progress", "done", "cancelled"].includes(action.status)) patch.status = action.status;
        if (typeof action.priority === "string" && PRIORITIES.includes(action.priority)) patch.priority = action.priority;
        if (action.due_at !== undefined) patch.due_at = asIso(action.due_at);
        if (!Object.keys(patch).length) {
          if (ctx.pendingId) {
            await supabase.from("ai_actions").update({ status: "failed", output: { ok: false, reason: "empty_patch" }, executed_at: new Date().toISOString() }).eq("id", ctx.pendingId);
          }
          reply += locale === "ar" ? "\n\n(لم يصلني أي تغيير واضح للمهمة.)" : "\n\n(No valid change was specified for the task.)";
        } else {
          patch.updated_at = new Date().toISOString();
          const { error: e } = await supabase.from("tasks").update(patch).eq("id", task.id);
          await note(!e, "update_task", { ...action, task_id: task.id }, { ar: `تم تحديث "${task.title}" فعلًا.`, en: `"${task.title}" actually updated.` });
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
  if (memoryEnabled && !forced) {
    const extract = await groq(groqKey, [
      { role: "system", content:
        `Extract durable facts worth remembering about the user from the USER's message below. ` +
        `Return ONLY a JSON array (possibly empty) of {"kind":"profile|goals|projects|tasks|conversation|knowledge","key":"short-snake-key","content":"one sentence"}. ` +
        `Only stable facts: preferences, personal details, stated goals, project facts, standing knowledge. ` +
        `Never store: transient requests, task contents themselves (they live in tasks), greetings, or anything the user asked you NOT to remember. ` +
        `Never store sensitive data (health details, religion, political views, financial account details, credentials) unless the user explicitly says "remember this". ` +
        `No markdown, no commentary — JSON array only.` },
      { role: "user", content: message },
    ], 1024, ctx.model);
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

  // --- Usage counting + plan limits (Phase 8) ---
  // Usage is always counted. A cap is only applied when app_config
  // enforce_plan_limits is true: the owner launched open with no in-app cap, so
  // this stays off until she turns it on. Admin accounts are never capped.
  const period = new Date().toISOString().slice(0, 10); // UTC day
  const { data: counter } = await supabase.from("usage_counters")
    .select("ai_messages").eq("user_id", user.id).eq("period", period).maybeSingle();
  const used = counter?.ai_messages ?? 0;

  // Provider + model come from app_config so the admin panel can change them
  // without a redeploy. Unset means the defaults.
  const { data: provRow } = await supabase.from("app_config").select("value").eq("key", "ai_provider").maybeSingle();
  const provider = typeof provRow?.value === "string" && provRow.value.trim() ? provRow.value.trim() : "groq";
  if (!SUPPORTED_PROVIDERS.includes(provider)) {
    return { error: json({ error: "ai_provider_not_supported", provider }, 500) };
  }
  const { data: modelRow } = await supabase.from("app_config").select("value").eq("key", "ai_model").maybeSingle();
  const model = typeof modelRow?.value === "string" && modelRow.value.trim() ? modelRow.value.trim() : DEFAULT_MODEL;

  const { data: cfgRow } = await supabase.from("app_config").select("value").eq("key", "enforce_plan_limits").maybeSingle();
  const enforceLimits = cfgRow?.value === true || cfgRow?.value === "true";
  if (enforceLimits) {
    const { data: adminRow } = await supabase.from("admin_users").select("user_id").eq("user_id", user.id).maybeSingle();
    if (!adminRow) {
      const { data: subRow } = await supabase.from("subscriptions").select("plan_id")
        .eq("user_id", user.id).eq("status", "active").maybeSingle();
      const planId = (subRow?.plan_id as string) ?? "free";
      const { data: planRow } = await supabase.from("plans").select("limits").eq("id", planId).maybeSingle();
      const rawCap = (planRow?.limits as Record<string, unknown> | null)?.ai_messages_per_day;
      const cap = Number(rawCap ?? 20);
      if (Number.isFinite(cap) && cap > 0 && used >= cap) {
        return { error: json({ error: "limit_reached", plan: planId, limit: cap, used, upgrade: true }, 429) };
      }
    }
  }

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

  // Confirm-before-act: resolve any parked action for this conversation.
  let forcedAction: Record<string, unknown> | null = null;
  let pendingId: string | null = null;
  let pendingCancelled = false;
  {
    const { data: pend } = await supabase.from("ai_actions").select("id,input,created_at")
      .eq("user_id", user.id).eq("conversation_id", convId).eq("status", "pending_approval")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (pend) {
      const fresh = Date.now() - new Date(pend.created_at as unknown as string).getTime() < 30 * 60 * 1000;
      const intent = fresh ? confirmIntent(message) : null;
      const reject = () => supabase.from("ai_actions")
        .update({ status: "rejected", executed_at: new Date().toISOString() }).eq("id", pend.id);
      if (intent === "confirm") {
        forcedAction = (pend.input ?? null) as Record<string, unknown> | null;
        pendingId = pend.id as string;
        // Status flips to executed/failed when the action actually runs (note()).
      } else if (intent === "cancel") {
        await reject();
        pendingCancelled = true;
      } else {
        // Expired or an unrelated message: never let a stale confirmation fire later.
        await reject();
      }
    }
  }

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
    `update_task and split_project are NOT executed right away: the system shows the user exactly what will change and asks them to confirm first. When you emit one of these, tell the user it needs their confirmation - never claim the change already happened.`,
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
      supabase, groqKey, model, userId: user.id, convId, userMsgId: userMsg.id,
      message, locale, timezone, actionsEnabled, memoryEnabled, baseMessages, stream,
      forcedAction, pendingId, pendingCancelled,
      anonKey: Deno.env.get("SUPABASE_ANON_KEY")!,
    },
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { error, ctx } = await setup(req);
    if (error) return error;

    const cancelText = (locale: string) => locale === "ar"
      ? "تمام، ألغيتها. لم يتغيّر شيء."
      : "Cancelled. Nothing was changed.";
    const storeAssistant = async (c: NonNullable<typeof ctx>, content: string) => {
      await c.supabase.from("messages").insert({
        conversation_id: c.convId, user_id: c.userId, role: "assistant", content,
      });
    };

    if (!ctx!.stream) {
      if (ctx!.pendingCancelled) {
        const text = cancelText(ctx!.locale);
        await storeAssistant(ctx!, text);
        return json({ conversation_id: ctx!.convId, reply: text, memories_saved: [], model: ctx!.model });
      }
      if (ctx!.forcedAction) {
        const out = await finishChat(ctx!, "");
        return json({ conversation_id: ctx!.convId, reply: out.reply, memories_saved: out.memoriesSaved, model: ctx!.model });
      }
      const chat = await groq(ctx!.groqKey, ctx!.baseMessages, 4096, ctx!.model);
      if (chat.error) return json({ error: "ai_upstream_error", status: chat.status, detail: chat.error }, 502);
      const out = await finishChat(ctx!, chat.content);
      return json({ conversation_id: ctx!.convId, reply: out.reply, memories_saved: out.memoriesSaved, model: ctx!.model });
    }

    const c = ctx!;
    const encoder = new TextEncoder();
    const sse = new ReadableStream({
      async start(controller) {
        const send = (obj: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
        try {
          if (c.pendingCancelled) {
            const text = cancelText(c.locale);
            await storeAssistant(c, text);
            send({ delta: text });
            send({ done: true, conversation_id: c.convId, reply: text, memories_saved: [], model: c.model });
          } else if (c.forcedAction) {
            const out = await finishChat(c, "");
            send({ delta: out.reply });
            send({ done: true, conversation_id: c.convId, reply: out.reply, memories_saved: out.memoriesSaved, model: c.model });
          } else {
            const first = await groqStream(c.groqKey, c.baseMessages, 4096, (d) => send({ delta: d }), c.model);
            if (first.error) {
              send({ error: "ai_upstream_error", status: first.status, detail: first.error });
            } else {
              const out = await finishChat(c, first.content);
              send({ done: true, conversation_id: c.convId, reply: out.reply, memories_saved: out.memoriesSaved, model: c.model });
            }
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
