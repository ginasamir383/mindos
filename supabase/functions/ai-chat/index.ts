// MINDOS ai-chat Edge Function (Deno).
// Receives { conversation_id?, message, locale? }, appends the user message,
// calls Groq (OpenAI-compatible), stores the assistant reply, returns it.
// Runs with the caller's JWT so RLS governs every table read/write.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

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

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } }
    );

    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    const groqKey = Deno.env.get("GROQ_API_KEY");
    if (!groqKey) return json({ error: "ai_not_configured" }, 500);

    const body = await req.json();
    const message = (body?.message ?? "").toString().trim();
    const locale = body?.locale === "ar" ? "ar" : "en";
    let convId: string | null = body?.conversation_id ?? null;
    if (!message) return json({ error: "message_required" }, 400);

    if (!convId) {
      const { data: conv, error } = await supabase
        .from("conversations")
        .insert({ user_id: user.id, title: message.slice(0, 60) })
        .select("id")
        .single();
      if (error) return json({ error: "conversation_create_failed", detail: error.message }, 500);
      convId = conv.id;
    }

    const { error: insErr } = await supabase.from("messages").insert({
      conversation_id: convId,
      user_id: user.id,
      role: "user",
      content: message,
    });
    if (insErr) return json({ error: "message_insert_failed", detail: insErr.message }, 500);

    const [{ data: history }, { data: profile }, { data: openTasks }] = await Promise.all([
      supabase.from("messages").select("role,content").eq("conversation_id", convId)
        .order("created_at", { ascending: true }).limit(20),
      supabase.from("profiles").select("display_name,timezone,language").eq("id", user.id).single(),
      supabase.from("tasks").select("title,status,priority,due_at")
        .in("status", ["todo", "in_progress"]).order("due_at", { nullsFirst: false }).limit(10),
    ]);

    const name = profile?.display_name ?? "the user";
    const taskLines = (openTasks ?? []).map((t) =>
      `- [${t.priority}] ${t.title}${t.due_at ? ` (due ${t.due_at})` : ""}`
    ).join("\n");
    const system = [
      `You are MINDOS, ${name}'s personal AI: a sharp, warm chief of staff inside their life-operating-system app.`,
      `Reply in ${locale === "ar" ? "Arabic" : "English"}. Be concise and practical. Use short paragraphs or bullet points when listing.`,
      `When the user asks about their tasks, goals or plans, use the live data below; never invent tasks or events.`,
      `When the user explicitly asks you to add/create a task, include exactly one line in your reply: ACTION:{"action":"create_task","title":"...","due_at":"<ISO8601 or null>","priority":"low|medium|high|urgent"} and then confirm it in prose. The system executes this line; never claim a task was added without emitting it. For any other kind of change (editing, deleting, goals, events), say you cannot do that yet.`,
      `Current open tasks (live from the database):${taskLines ? `\n${taskLines}` : " none"}`,
      `The user's timezone is ${profile?.timezone ?? "Africa/Cairo"}; interpret relative dates/times in that timezone and emit due_at as ISO8601 UTC.`,
    ].join("\n");

    const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "openai/gpt-oss-120b",
        temperature: 0.7,
        max_tokens: 4096,
        messages: [
          { role: "system", content: system },
          ...(history ?? [])
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role, content: m.content })),
        ],
      }),
    });
    if (!groqRes.ok) {
      const detail = (await groqRes.text()).slice(0, 300);
      return json({ error: "ai_upstream_error", status: groqRes.status, detail }, 502);
    }
    const data = await groqRes.json();
    let reply: string = data?.choices?.[0]?.message?.content ?? "";

    // Execute a declared action server-side; the model may only claim what succeeds.
    const actionMatch = reply.match(/ACTION:(\{[^\n]*\})/);
    if (actionMatch) {
      reply = reply.replace(actionMatch[0], "").trim();
      try {
        const action = JSON.parse(actionMatch[1]);
        if (action.action === "create_task" && typeof action.title === "string" && action.title.trim()) {
          const priority = ["low", "medium", "high", "urgent"].includes(action.priority) ? action.priority : "medium";
          let dueAt: string | null = null;
          if (action.due_at) { const d = new Date(action.due_at); if (!isNaN(d.getTime())) dueAt = d.toISOString(); }
          const { error: taskErr } = await supabase.from("tasks").insert({
            user_id: user.id, title: action.title.trim().slice(0, 200), due_at: dueAt, priority, source: "ai",
          });
          reply += taskErr
            ? (locale === "ar" ? "\n\n(تعذّر إضافة المهمة فعليًا — أضفها من صفحة المهام.)" : "\n\n(I couldn't actually add that task — please add it from the Tasks page.)")
            : (locale === "ar" ? "\n\n✅ تمت إضافة المهمة فعلًا إلى قائمتك." : "\n\n✅ Task actually added to your list.");
        }
      } catch {
        reply += locale === "ar" ? "\n\n(تعذّر تنفيذ الإجراء.)" : "\n\n(Could not perform that action.)";
      }
    }

    await supabase.from("messages").insert({
      conversation_id: convId,
      user_id: user.id,
      role: "assistant",
      content: reply,
    });

    return json({ conversation_id: convId, reply });
  } catch (e) {
    return json({ error: "internal", detail: String((e as Error)?.message ?? e) }, 500);
  }
});
