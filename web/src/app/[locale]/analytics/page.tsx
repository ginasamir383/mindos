"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Nav from "@/components/Nav";

type Task = {
  id: string;
  status: "todo" | "in_progress" | "done" | "deferred" | "cancelled";
  priority: "low" | "medium" | "high" | "urgent";
  domain: string | null;
  due_at: string | null;
  created_at: string;
  completed_at: string | null;
};

const PRIORITIES = ["urgent", "high", "medium", "low"] as const;
const PRIORITY_COLOR: Record<string, string> = {
  urgent: "#f87171",
  high: "#fbbf24",
  medium: "#38bdf8",
  low: "#94a3b8",
};

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export default function AnalyticsPage() {
  const t = useTranslations("analytics");
  const p = useTranslations("tasks.priority");
  const c = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace(`/${locale}/login/`); return; }
      const { data } = await supabase
        .from("tasks")
        .select("id,status,priority,domain,due_at,created_at,completed_at")
        .order("created_at", { ascending: false });
      setTasks((data ?? []) as Task[]);
      setReady(true);
    })();
  }, [locale, router]);

  const stats = useMemo(() => {
    const now = new Date();
    const today = startOfDay(now);
    const weekAgo = new Date(today.getTime() - 6 * 86400000); // today + previous 6 days
    const prevWeekStart = new Date(today.getTime() - 13 * 86400000);
    const prevWeekEnd = new Date(today.getTime() - 7 * 86400000); // exclusive of current window

    const live = tasks.filter((x) => x.status !== "cancelled");
    const done = live.filter((x) => x.status === "done");

    const completionRate = live.length ? Math.round((done.length / live.length) * 100) : 0;

    const doneThisWeek = done.filter((x) => x.completed_at && new Date(x.completed_at) >= weekAgo).length;
    const doneLastWeek = done.filter((x) => {
      if (!x.completed_at) return false;
      const d = new Date(x.completed_at);
      return d >= prevWeekStart && d < prevWeekEnd;
    }).length;
    const weekDelta = doneLastWeek === 0
      ? (doneThisWeek === 0 ? 0 : 100)
      : Math.round(((doneThisWeek - doneLastWeek) / doneLastWeek) * 100);

    // completion rate of what fell due in the last 7 days (only tasks that had a due date)
    const dueThisWeek = live.filter((x) => x.due_at && new Date(x.due_at) >= weekAgo);
    const dueThisWeekDone = dueThisWeek.filter((x) => x.status === "done").length;
    const onTimeRate = dueThisWeek.length ? Math.round((dueThisWeekDone / dueThisWeek.length) * 100) : 0;

    const open = live.filter((x) => x.status === "todo" || x.status === "in_progress");
    const overdue = open.filter((x) => x.due_at && new Date(x.due_at) < now).length;
    const deferred = live.filter((x) => x.status === "deferred").length;

    const byPriority = PRIORITIES.map((k) => ({
      key: k,
      open: open.filter((x) => x.priority === k).length,
      done: done.filter((x) => x.priority === k).length,
    }));
    const maxPriority = Math.max(1, ...byPriority.map((x) => x.open + x.done));

    const domainMap = new Map<string, { open: number; done: number }>();
    for (const x of live) {
      const key = (x.domain ?? "").trim();
      if (!key) continue;
      const cur = domainMap.get(key) ?? { open: 0, done: 0 };
      if (x.status === "done") cur.done += 1;
      else if (x.status === "todo" || x.status === "in_progress") cur.open += 1;
      domainMap.set(key, cur);
    }
    const byDomain = [...domainMap.entries()]
      .map(([key, v]) => ({ key, ...v }))
      .sort((a, b) => (b.open + b.done) - (a.open + a.done))
      .slice(0, 6);
    const maxDomain = Math.max(1, ...byDomain.map((x) => x.open + x.done));

    return {
      total: live.length, doneCount: done.length, openCount: open.length,
      completionRate, doneThisWeek, doneLastWeek, weekDelta, onTimeRate, dueThisWeekCount: dueThisWeek.length,
      overdue, deferred, byPriority, maxPriority, byDomain, maxDomain,
    };
  }, [tasks]);

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  const deltaLabel = stats.weekDelta > 0
    ? t("up", { pct: String(stats.weekDelta) })
    : stats.weekDelta < 0
      ? t("down", { pct: String(Math.abs(stats.weekDelta)) })
      : t("flat");

  return (
    <main className="min-h-screen p-6 max-w-6xl mx-auto">
      <header className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <h1 className="text-2xl font-bold brand-gradient">MINDOS</h1>
        <Nav current="analytics" />
      </header>

      <h2 className="text-3xl font-semibold mb-1">{t("title")}</h2>
      <p className="text-dim mb-8">{t("subtitle")}</p>

      {stats.total === 0 ? (
        <p className="card text-dim">{t("noData")}</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <section className="card">
            <h3 className="font-semibold mb-3">{t("completionRate")}</h3>
            <div className="text-4xl font-bold brand-gradient">{stats.completionRate}%</div>
            <p className="text-dim text-xs mt-2">
              {t("completionDetail", { done: String(stats.doneCount), total: String(stats.total) })}
            </p>
          </section>

          <section className="card">
            <h3 className="font-semibold mb-3">{t("thisWeek")}</h3>
            <div className="text-4xl font-bold brand-gradient">{stats.doneThisWeek}</div>
            <p className="text-dim text-xs mt-2">
              {t("lastWeekDetail", { n: String(stats.doneLastWeek) })} · {deltaLabel}
            </p>
          </section>

          <section className="card">
            <h3 className="font-semibold mb-3">{t("onTime")}</h3>
            <div className="text-4xl font-bold brand-gradient">{stats.onTimeRate}%</div>
            <p className="text-dim text-xs mt-2">{t("onTimeDetail", { n: String(stats.dueThisWeekCount) })}</p>
          </section>

          <section className="card">
            <h3 className="font-semibold mb-3">{t("byPriority")}</h3>
            <ul className="flex flex-col gap-2 text-sm">
              {stats.byPriority.map((row) => (
                <li key={row.key}>
                  <div className="flex justify-between mb-1">
                    <span>{p(row.key)}</span>
                    <span className="text-dim">{t("openDone", { open: String(row.open), done: String(row.done) })}</span>
                  </div>
                  <div className="h-2 rounded-full flex overflow-hidden" style={{ background: "var(--card-border)" }}>
                    <div style={{ width: `${(row.open / stats.maxPriority) * 100}%`, background: PRIORITY_COLOR[row.key] }} />
                    <div style={{ width: `${(row.done / stats.maxPriority) * 100}%`, background: "var(--primary-soft)", opacity: 0.45 }} />
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <h3 className="font-semibold mb-3">{t("byDomain")}</h3>
            {stats.byDomain.length === 0 ? (
              <p className="text-dim text-sm">{t("noDomains")}</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {stats.byDomain.map((row) => (
                  <li key={row.key}>
                    <div className="flex justify-between mb-1">
                      <span>{row.key}</span>
                      <span className="text-dim">{row.open + row.done}</span>
                    </div>
                    <div className="h-2 rounded-full" style={{ background: "var(--card-border)" }}>
                      <div
                        className="h-2 rounded-full"
                        style={{ width: `${((row.open + row.done) / stats.maxDomain) * 100}%`, background: "var(--primary)" }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <h3 className="font-semibold mb-3">{t("risks")}</h3>
            <ul className="flex flex-col gap-3 text-sm">
              <li className="flex justify-between">
                <span>{t("overdue")}</span>
                <span style={{ color: stats.overdue ? "#f87171" : "var(--text-dim)" }}>{stats.overdue}</span>
              </li>
              <li className="flex justify-between">
                <span>{t("deferred")}</span>
                <span className="text-dim">{stats.deferred}</span>
              </li>
              <li className="flex justify-between">
                <span>{t("openTasks")}</span>
                <span className="text-dim">{stats.openCount}</span>
              </li>
            </ul>
          </section>
        </div>
      )}
    </main>
  );
}
