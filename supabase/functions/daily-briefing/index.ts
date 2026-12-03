// MINDOS daily-briefing (cron, hourly).
// Builds one briefing per user per local day from real rows only: today's
// events, open tasks due today or already overdue, and active goals. The prose
// comes from Groq; if Groq is unavailable the briefing is stored with
// content.source = "template" and a factual, deterministic summary instead, so
// nothing ever claims AI work that did not happen.
// Each user is evaluated in their own timezone (profiles.timezone) at
// BRIEFING_HOUR local time; a second run the same local day is a no-op.
// Service role + shared cron token (cron_config), same as suggestions-engine.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MODEL = "openai/gpt-oss-120b";
const BRIEFING_HOUR = 7;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function localDate(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
function localHour(date: Date, timeZone: string) {
  const h = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hour12: false }).format(date);
  return Number(h);
}
function localTime(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

type Briefing = { summary: string; focus: string[]; risks: string[]; source: "ai" | "template" };

// Models sometimes prepend a greeting ("صباح الخير يا ...،") even when told not
// to. The card already has its own title and the header has its own greeting, so
// strip a leading one instead of showing two different greetings.
const LEADING_GREETING = /^\s*(?:صباح الخير|مساء الخير|صباح النور|أهلاً|اهلاً|مرحبا|مرحباً|Good morning|Good evening|Hello|Hi)\b[^،,.:؛\n]{0,40}[،,.:؛]?\s*/i;
function stripGreeting(text: string): string {
  return String(text ?? "").replace(LEADING_GREETING, "").trim();
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const groqKey = Deno.env.get("GROQ_API_KEY");

    const { data: cfg, error: cfgErr } = await supabase.from("cron_config").select("token").limit(1).maybeSingle();
    if (cfgErr) return json({ error: "config_read_failed", detail: cfgErr.message }, 500);
    if (!cfg?.token) return json({ error: "no_token" }, 500);
    if (req.headers.get("x-cron-secret") !== cfg.token) return json({ error: "forbidden" }, 403);

    // QA / manual trigger: {force: true, user_id} bypasses the hour check for one user.
    let force: { user_id?: string } | null = null;
    try {
      const body = await req.json();
      if (body?.force === true) force = { user_id: body?.user_id };
    } catch { /* no body: normal cron run */ }

    const now = new Date();
    const { data: profiles } = await supabase.from("profiles").select("id, display_name, language, timezone");
    const { data: settings } = await supabase.from("user_settings").select("user_id, notification_prefs");
    const prefsOf = (uid: string) =>
      (((settings ?? []).find((s) => s.user_id === uid)?.notification_prefs ?? {}) as { briefing?: boolean });

    const results: Record<string, unknown>[] = [];
    let created = 0;

    for (const p of profiles ?? []) {
      const uid = p.id as string;
      if (force && force.user_id && force.user_id !== uid) continue;
      const tz = (p.timezone as string) || "Africa/Cairo";
      const lang = (p.language as string) === "en" ? "en" : "ar";

      if (!force) {
        if (prefsOf(uid).briefing === false) continue;
        if (localHour(now, tz) !== BRIEFING_HOUR) continue;
      }

      const forDate = localDate(now, tz);
      const { data: existing } = await supabase
        .from("briefings").select("id").eq("user_id", uid).eq("for_date", forDate).maybeSingle();
      if (existing && !force) { results.push({ user_id: uid, skipped: "already_today" }); continue; }
      if (existing && force) { results.push({ user_id: uid, skipped: "already_today_force" }); continue; }

      const from = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
      const to = new Date(now.getTime() + 48 * 3600 * 1000).toISOString();
      const [{ data: events }, { data: tasks }, { data: goals }] = await Promise.all([
        supabase.from("events").select("title,start_at,location").gte("start_at", from).lte("start_at", to).eq("user_id", uid),
        supabase.from("tasks").select("title,due_at,priority,status").eq("user_id", uid).in("status", ["todo", "in_progress"]),
        supabase.from("goals").select("title,progress_pct").eq("user_id", uid).eq("status", "active").limit(5),
      ]);

      const todayEvents = (events ?? [])
        .filter((e) => localDate(new Date(e.start_at as string), tz) === forDate)
        .sort((a, b) => String(a.start_at).localeCompare(String(b.start_at)));
      const overdueTasks = (tasks ?? []).filter((t) => t.due_at && new Date(t.due_at as string) < now);
      const dueToday = (tasks ?? []).filter((t) => t.due_at && localDate(new Date(t.due_at as string), tz) === forDate);

      const facts = {
        date: forDate,
        events: todayEvents.map((e) => `${localTime(new Date(e.start_at as string), tz)} ${e.title}${e.location ? ` (${e.location})` : ""}`),
        due_today: dueToday.map((t) => `${t.title} [${t.priority}]`),
        overdue: overdueTasks.map((t) => `${t.title} (${String(t.due_at).slice(0, 10)})`),
        goals: (goals ?? []).map((g) => `${g.title} ${g.progress_pct}%`),
      };

      let content: Briefing;
      const template: Briefing = {
        summary: lang === "en"
          ? `${facts.events.length} event(s) and ${facts.due_today.length} task(s) due today, ${facts.overdue.length} overdue.`
          : `${facts.events.length} موعد و${facts.due_today.length} مهمة مستحقة اليوم، و${facts.overdue.length} مهمة متأخرة.`,
        focus: [...facts.events.slice(0, 3), ...facts.due_today.slice(0, 3)],
        risks: facts.overdue.slice(0, 3),
        source: "template",
      };

      if (groqKey) {
        const prompt = lang === "en"
          ? `Write a short daily briefing using ONLY these facts. Do not open with a greeting or the user\'s name and do not mention the time of day; start directly with the content. Reply with strict JSON: {"summary": string, "focus": string[], "risks": string[]}. summary is 1-2 sentences, focus has at most 3 short action items, risks at most 3 short lines (empty array when none). Facts: ${JSON.stringify(facts)}`
          : `اكتبي ملخصاً موجزاً لليوم باستخدام هذه الحقائق فقط، بصيغة المؤنث وبالعربية، من غير أي تحية ومن غير ذكر الاسم أو وقت اليوم؛ ابدئي بالمحتوى مباشرة. ردّي بـ JSON صارم فقط: {"summary": string, "focus": string[], "risks": string[]}. الملخص جملة أو جملتان، focus بحد أقصى ٣ خطوات قصيرة، risks بحد أقصى ٣ أسطر قصيرة (مصفوفة فارغة إن لم يوجد). الحقائق: ${JSON.stringify(facts)}`;
        try {
          const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              model: MODEL, temperature: 0.4, max_tokens: 500,
              messages: [{ role: "user", content: prompt }],
            }),
          });
          if (res.ok) {
            const data = await res.json();
            const text = String(data?.choices?.[0]?.message?.content ?? "");
            const start = text.indexOf("{");
            const end = text.lastIndexOf("}");
            if (start >= 0 && end > start) {
              const parsed = JSON.parse(text.slice(start, end + 1));
              if (typeof parsed?.summary === "string" && parsed.summary.trim()) {
                content = {
                  summary: parsed.summary.trim(),
                  focus: Array.isArray(parsed.focus) ? parsed.focus.slice(0, 3).map((x: unknown) => String(x)) : [],
                  risks: Array.isArray(parsed.risks) ? parsed.risks.slice(0, 3).map((x: unknown) => String(x)) : [],
                  source: "ai",
                };
              } else content = template;
            } else content = template;
          } else content = template;
        } catch {
          content = template;
        }
      } else {
        content = template;
      }
      if (content && typeof (content as { summary?: unknown }).summary === "string") {
        const c = content as { summary: string; focus?: string[]; risks?: string[] };
        content = {
          ...c,
          summary: stripGreeting(c.summary),
          focus: (c.focus ?? []).map(stripGreeting),
          risks: (c.risks ?? []).map(stripGreeting),
        } as typeof content;
      }
      const briefing = content!;

      const { error: insErr } = await supabase.from("briefings").insert({ user_id: uid, for_date: forDate, content: briefing });
      if (insErr) { results.push({ user_id: uid, error: insErr.message }); continue; }
      await supabase.from("notifications").insert({
        user_id: uid,
        type: "briefing",
        title: lang === "en" ? "Your daily briefing" : "ملخص يومك",
        body: briefing.summary.slice(0, 500),
        data: { for_date: forDate, key: `briefing:${forDate}` },
      });
      created += 1;
      results.push({ user_id: uid, for_date: forDate, source: briefing.source });
    }

    return json({ ok: true, users: (profiles ?? []).length, briefings_created: created, results });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
