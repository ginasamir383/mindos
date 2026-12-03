"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Suggestion = { id: string; type: string; payload: Record<string, unknown> };
type Task = { id: string; title: string; status: string; due_at: string | null };
type Goal = { id: string; title: string; progress_pct: number };
type Project = { id: string; name: string; progress_pct: number };
type EventRow = { id: string; title: string; start_at: string };

export default function DashboardPage() {
  const t = useTranslations("dashboard");
  const c = useTranslations("common");
  const nav = useTranslations("nav");
  const locale = useLocale();
  const router = useRouter();
  const [name, setName] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [donePct, setDonePct] = useState(0);
  const st = useTranslations("dashboard.suggestionTypes");
  const [ready, setReady] = useState(false);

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

      const [{ data: t }, { data: allT }, { data: g }, { data: p }, { data: e }, { data: s }] = await Promise.all([
        supabase.from("tasks").select("id,title,status,due_at").neq("status", "done").neq("status", "cancelled").order("due_at").limit(5),
        supabase.from("tasks").select("status"),
        supabase.from("goals").select("id,title,progress_pct").eq("status", "active").limit(4),
        supabase.from("projects").select("id,name,progress_pct").eq("status", "active").limit(4),
        supabase.from("events").select("id,title,start_at").gte("start_at", todayStart.toISOString()).lte("start_at", todayEnd.toISOString()).order("start_at").limit(5),
        supabase.from("suggestions").select("id,type,payload").eq("status", "pending").order("created_at", { ascending: false }).limit(3),
      ]);
      setTasks(t ?? []);
      setGoals(g ?? []);
      setProjects(p ?? []);
      setEvents(e ?? []);
      setSuggestions(s ?? []);
      const total = (allT ?? []).length;
      const done = (allT ?? []).filter((x) => x.status === "done").length;
      setDonePct(total ? Math.round((done / total) * 100) : 0);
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

  const hour = new Date().getHours();
  const greeting = hour >= 5 && hour < 18 ? t("greetingMorning") : t("greetingEvening");

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  return (
    <main className="min-h-screen p-6 max-w-6xl mx-auto">
      <header className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold brand-gradient">MINDOS</h1>
        <nav className="flex gap-4 text-sm text-dim items-center">
          <Link href={`/${locale}/dashboard/`} className="hover:underline">{nav("dashboard")}</Link>
          <Link href={`/${locale}/tasks/`} className="hover:underline">{nav("tasks")}</Link>
          <Link href={`/${locale}/goals/`} className="hover:underline">{nav("goals")}</Link>
          <Link href={`/${locale}/calendar/`} className="hover:underline">{nav("calendar")}</Link>
          <Link href={`/${locale}/projects/`} className="hover:underline">{nav("projects")}</Link>
          <Link href={`/${locale}/chat/`} className="hover:underline">{nav("assistant")}</Link>
          <Link href={`/${locale}/memory/`} className="hover:underline">{nav("memory")}</Link>
          <button onClick={logout} className="hover:underline">{c("logout")}</button>
        </nav>
      </header>

      <h2 className="text-3xl font-semibold mb-1">{greeting}{name ? `، ${name}` : ""}</h2>
      <p className="text-dim mb-8">{t("todaySummary")}</p>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <section className="card">
          <h3 className="font-semibold mb-3">{t("tasks")}</h3>
          {tasks.length === 0 ? <p className="text-dim text-sm">{t("emptyTasks")}</p> : (
            <ul className="flex flex-col gap-2 text-sm">
              {tasks.map((x) => <li key={x.id} className="flex justify-between"><span>{x.title}</span></li>)}
            </ul>
          )}
        </section>

        <section className="card">
          <h3 className="font-semibold mb-3">{t("upcoming")}</h3>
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
          <h3 className="font-semibold mb-3">{t("completion")}</h3>
          <div className="text-4xl font-bold brand-gradient">{donePct}%</div>
        </section>

        <section className="card">
          <h3 className="font-semibold mb-3">{t("goals")}</h3>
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
          <h3 className="font-semibold mb-3">{t("projects")}</h3>
          {projects.length === 0 ? <p className="text-dim text-sm">{t("emptyProjects")}</p> : (
            <ul className="flex flex-col gap-2 text-sm">
              {projects.map((p) => <li key={p.id} className="flex justify-between"><span>{p.name}</span><span className="text-dim">{p.progress_pct}%</span></li>)}
            </ul>
          )}
        </section>

        <section className="card">
          <h3 className="font-semibold mb-3">{t("suggestions")}</h3>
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
