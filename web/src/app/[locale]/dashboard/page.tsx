"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import Nav from "@/components/Nav";

type Suggestion = { id: string; type: string; payload: Record<string, unknown> };
type Task = { id: string; title: string; status: string; due_at: string | null };
type Goal = { id: string; title: string; progress_pct: number };
type Project = { id: string; name: string; progress_pct: number };
type EventRow = { id: string; title: string; start_at: string };
type Briefing = { for_date: string; content: { summary?: string; focus?: string[]; risks?: string[] } };

export default function DashboardPage() {
  const t = useTranslations("dashboard");
  const c = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [name, setName] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [unread, setUnread] = useState(0);
  const [donePct, setDonePct] = useState(0);
  const st = useTranslations("dashboard.suggestionTypes");
  const [ready, setReady] = useState(false);
  const [showWelcome, setShowWelcome] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        router.replace(`/${locale}/login/`);
        return;
      }
      const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", user.id).single();
      setName(profile?.display_name ?? "");

      const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
      const todayEnd = new Date(); todayEnd.setHours(23, 59, 59, 999);

      const [{ data: t }, { data: allT }, { data: g }, { data: p }, { data: e }, { data: s }, { data: br }, { count: ncount }] = await Promise.all([
        supabase.from("tasks").select("id,title,status,due_at").neq("status", "done").neq("status", "cancelled").order("due_at").limit(5),
        supabase.from("tasks").select("status"),
        supabase.from("goals").select("id,title,progress_pct").eq("status", "active").limit(4),
        supabase.from("projects").select("id,name,progress_pct").eq("status", "active").limit(4),
        supabase.from("events").select("id,title,start_at").gte("start_at", todayStart.toISOString()).lte("start_at", todayEnd.toISOString()).order("start_at").limit(5),
        supabase.from("suggestions").select("id,type,payload").eq("status", "pending").order("created_at", { ascending: false }).limit(3),
        supabase.from("briefings").select("for_date,content").order("for_date", { ascending: false }).limit(1),
        supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
      ]);
      setTasks(t ?? []);
      setGoals(g ?? []);
      setProjects(p ?? []);
      setEvents(e ?? []);
      setSuggestions(s ?? []);
      setBriefing(((br ?? [])[0] ?? null) as Briefing | null);
      setUnread(ncount ?? 0);
      const total = (allT ?? []).length;
      const done = (allT ?? []).filter((x) => x.status === "done").length;
      setDonePct(total ? Math.round((done / total) * 100) : 0);
      const { data: us } = await supabase.from("user_settings").select("welcome_dismissed").eq("user_id", user.id).maybeSingle();
      setShowWelcome(!us?.welcome_dismissed);
      setReady(true);
    })();
  }, [locale, router]);

  function suggestionText(s: Suggestion): string {
    const p = s.payload as Record<string, unknown>;
    const fill = (tpl: string, vars: Record<string, string>) =>
      tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
    const dateOf = (v: unknown) => typeof v === "string" ? v.slice(0, 10) : "";
    switch (s.type) {
      case "overload":
        return fill(st("overload"), { count: String(p.count ?? ""), date: String(p.date ?? "") });
      case "deadline_risk":
        return p.overdue
          ? fill(st("deadline_risk_overdue"), { title: String(p.title ?? ""), date: dateOf(p.due_at) })
          : fill(st("deadline_risk_soon"), { title: String(p.title ?? ""), priority: String(p.priority ?? "") });
      case "stalled_goal":
        return fill(st("stalled_goal"), { title: String(p.title ?? ""), days: String(p.days_stalled ?? "") });
      case "schedule_conflict": {
        const titles = Array.isArray(p.titles) ? p.titles as string[] : [];
        return fill(st("schedule_conflict"), { a: titles[0] ?? "", b: titles[1] ?? "" });
      }
      case "time_optimization":
        return fill(st("time_optimization"), { count: String(p.count ?? "") });
      default:
        return s.type;
    }
  }

  async function resolveSuggestion(id: string, status: "accepted" | "dismissed") {
    const supabase = createClient();
    await supabase.from("suggestions").update({ status, resolved_at: new Date().toISOString() }).eq("id", id);
    setSuggestions((prev) => prev.filter((x) => x.id !== id));
  }

  async function logout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace(`/${locale}/login/`);
  }

  async function dismissWelcome() {
    setShowWelcome(false);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from("user_settings").upsert(
      { user_id: user.id, welcome_dismissed: true, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
  }

  const hour = new Date().getHours();
  const greeting = hour >= 5 && hour < 18 ? t("greetingMorning") : t("greetingEvening");

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  return (
    <main className="min-h-screen p-6 max-w-6xl mx-auto">
      <Nav current="dashboard" />

      <section className="page-hero">
        <h2 className="text-3xl font-semibold mb-1">{greeting}{name ? (locale === "ar" ? `، ${name}` : `, ${name}`) : ""}</h2>
        <p className="text-dim mb-4">{t("todaySummary")}</p>
        <div className="flex flex-wrap gap-6">
          <div className="stat">
            <span className="stat-value brand-gradient">{tasks.length}</span>
            <span className="stat-label">{tasks.length === 1 ? t("openNowOne") : t("openNow")}</span>
          </div>
          <div className="stat">
            <span className="stat-value brand-gradient">{donePct}%</span>
            <span className="stat-label">{t("completion")}</span>
          </div>
          <div className="stat">
            <span className="stat-value brand-gradient">{events.length}</span>
            <span className="stat-label">{events.length === 1 ? t("eventsTodayOne") : t("eventsToday")}</span>
          </div>
          <div className="stat">
            <span className="stat-value brand-gradient">{suggestions.length}</span>
            <span className="stat-label">{suggestions.length === 1 ? t("suggestionsCountOne") : t("suggestionsCount")}</span>
          </div>
        </div>
      </section>

      {showWelcome && (
        <section className="card mb-4" aria-label={t("welcomeTitle")}>
          <h3 className="card-title"><span className="chip">✦</span>{t("welcomeTitle")}</h3>
          <p className="text-sm mb-3">{t("welcomeBody")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/${locale}/tasks/`} className="btn-ghost !py-1.5 !px-3 text-sm">{t("welcomeTasks")}</Link>
            <Link href={`/${locale}/chat/`} className="btn-ghost !py-1.5 !px-3 text-sm">{t("welcomeAssistant")}</Link>
            <Link href={`/${locale}/memory/`} className="btn-ghost !py-1.5 !px-3 text-sm">{t("welcomeMemory")}</Link>
            <button onClick={dismissWelcome} className="btn-primary !py-1.5 !px-3 text-sm ms-auto">{t("welcomeDismiss")}</button>
          </div>
        </section>
      )}

      <section className="card mb-4">
        <div className="flex items-center justify-between gap-3 mb-2">
          <h3 className="card-title !mb-0"><span className="chip">☀</span>{t("briefing")}</h3>
          {unread > 0 && (
            <Link href={`/${locale}/notifications/`} className="text-xs hover:underline" style={{ color: "var(--primary)" }}>
              {t("unreadCount", { n: unread })}
            </Link>
          )}
        </div>
        {briefing?.content?.summary ? (
          <div className="text-sm">
            <p className="mb-2">{briefing.content.summary}</p>
            {!!briefing.content.focus?.length && (
              <ul className="list-disc ps-5 text-dim">
                {briefing.content.focus.slice(0, 4).map((f, i) => <li key={i}>{f}</li>)}
              </ul>
            )}
            <p className="text-xs text-dim mt-2">{t("briefingFor", { date: briefing.for_date })}</p>
          </div>
        ) : (
          <p className="text-dim text-sm">{t("briefingEmpty")}</p>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <section className="card">
          <h3 className="card-title"><span className="chip">✓</span>{t("tasks")}</h3>
          {tasks.length === 0 ? <p className="text-dim text-sm">{t("emptyTasks")}</p> : (
            <ul className="flex flex-col gap-2 text-sm">
              {tasks.map((x) => <li key={x.id} className="flex justify-between"><span>{x.title}</span></li>)}
            </ul>
          )}
        </section>

        <section className="card">
          <h3 className="card-title"><span className="chip">▤</span>{t("upcoming")}</h3>
          {events.length === 0 ? <p className="text-dim text-sm">{t("emptyEvents")}</p> : (
            <ul className="flex flex-col gap-2 text-sm">
              {events.map((x) => (
                <li key={x.id} className="flex justify-between">
                  <span>{x.title}</span>
                  <span className="text-dim">{new Date(x.start_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <h3 className="card-title"><span className="chip">◔</span>{t("completion")}</h3>
          <div className="text-4xl font-bold brand-gradient">{donePct}%</div>
        </section>

        <section className="card">
          <h3 className="card-title"><span className="chip">◎</span>{t("goals")}</h3>
          {goals.length === 0 ? <p className="text-dim text-sm">{t("emptyGoals")}</p> : (
            <ul className="flex flex-col gap-3 text-sm">
              {goals.map((g) => (
                <li key={g.id}>
                  <div className="flex justify-between mb-1"><span>{g.title}</span><span className="text-dim">{g.progress_pct}%</span></div>
                  <div className="h-1.5 rounded-full" style={{ background: "var(--card-border)" }}>
                    <div className="h-1.5 rounded-full" style={{ width: `${g.progress_pct}%`, background: "var(--primary)" }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <h3 className="card-title"><span className="chip">◈</span>{t("projects")}</h3>
          {projects.length === 0 ? <p className="text-dim text-sm">{t("emptyProjects")}</p> : (
            <ul className="flex flex-col gap-2 text-sm">
              {projects.map((p) => <li key={p.id} className="flex justify-between"><span>{p.name}</span><span className="text-dim">{p.progress_pct}%</span></li>)}
            </ul>
          )}
        </section>

        <section className="card">
          <h3 className="card-title"><span className="chip">✧</span>{t("suggestions")}</h3>
          {suggestions.length === 0 ? (
            <p className="text-dim text-sm">{st("empty")}</p>
          ) : (
            <ul className="flex flex-col gap-3 text-sm">
              {suggestions.map((s) => (
                <li key={s.id}>
                  <p className="mb-1">{suggestionText(s)}</p>
                  <div className="flex gap-3 text-xs">
                    <button onClick={() => resolveSuggestion(s.id, "accepted")} className="text-dim hover:underline">{st("accept")}</button>
                    <button onClick={() => resolveSuggestion(s.id, "dismissed")} className="text-dim hover:underline">{st("dismiss")}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Link href={`/${locale}/chat/`} className="block mt-4 text-sm hover:underline" style={{ color: "var(--primary)" }}>{t("askPlaceholder")}</Link>
        </section>
      </div>
    </main>
  );
}
