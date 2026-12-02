"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Event = {
  id: string;
  title: string;
  description: string | null;
  start_at: string;
  end_at: string | null;
  timezone: string;
};
type TaskDue = { id: string; title: string; due_at: string; status: string; priority: string };

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sameDay(a: Date, b: Date, tz: string) {
  const f = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: tz });
  return f(a) === f(b);
}
function dayKey(d: Date, tz: string) {
  return d.toLocaleDateString("en-CA", { timeZone: tz });
}

export default function CalendarPage() {
  const c = useTranslations("common");
  const t = useTranslations("calendar");
  const locale = useLocale();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState("");
  const [tz, setTz] = useState("Africa/Cairo");
  const [events, setEvents] = useState<Event[]>([]);
  const [tasks, setTasks] = useState<TaskDue[]>([]);
  const [view, setView] = useState<"month" | "week" | "day">("month");
  const [cursor, setCursor] = useState(() => new Date());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [desc, setDesc] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<Event>>({});

  async function load() {
    const supabase = createClient();
    const from = new Date(cursor); from.setMonth(from.getMonth() - 1);
    const to = new Date(cursor); to.setMonth(to.getMonth() + 2);
    const [{ data: ev }, { data: tk }] = await Promise.all([
      supabase.from("events").select("*")
        .gte("start_at", from.toISOString()).lte("start_at", to.toISOString())
        .order("start_at"),
      supabase.from("tasks").select("id,title,due_at,status,priority")
        .not("due_at", "is", null).neq("status", "cancelled")
        .gte("due_at", from.toISOString()).lte("due_at", to.toISOString()),
    ]);
    setEvents((ev ?? []) as Event[]);
    setTasks((tk ?? []) as TaskDue[]);
  }

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace(`/${locale}/login/`); return; }
      setUserId(user.id);
      const { data: p } = await supabase.from("profiles").select("timezone").eq("id", user.id).single();
      if (p?.timezone) setTz(p.timezone);
      await load();
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, router, cursor]);

  // Conflict detection: any two events overlapping in time.
  const conflicts = useMemo(() => {
    const ids = new Set<string>();
    const sorted = [...events].sort((a, b) => a.start_at.localeCompare(b.start_at));
    for (let i = 0; i < sorted.length; i++) {
      const aEnd = sorted[i].end_at ? new Date(sorted[i].end_at!) : new Date(new Date(sorted[i].start_at).getTime() + 3600000);
      for (let j = i + 1; j < sorted.length; j++) {
        const bStart = new Date(sorted[j].start_at);
        if (bStart >= aEnd) break;
        ids.add(sorted[i].id); ids.add(sorted[j].id);
      }
    }
    return ids;
  }, [events]);

  function eventsOn(day: Date) {
    return events.filter((e) => sameDay(new Date(e.start_at), day, tz));
  }
  function tasksOn(day: Date) {
    return tasks.filter((x) => sameDay(new Date(x.due_at), day, tz));
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !start || saving) return;
    setSaving(true);
    setError("");
    const { error: err } = await createClient().from("events").insert({
      user_id: userId, title: title.trim().slice(0, 200),
      start_at: new Date(start).toISOString(),
      end_at: end ? new Date(end).toISOString() : null,
      description: desc.trim() || null, timezone: tz,
    });
    if (err) setError(err.message);
    setTitle(""); setStart(""); setEnd(""); setDesc(""); setShowForm(false);
    await load();
    setSaving(false);
  }

  function startEdit(ev: Event) {
    setEditId(ev.id);
    setEditDraft({
      title: ev.title,
      start_at: toLocalInput(ev.start_at),
      end_at: ev.end_at ? toLocalInput(ev.end_at) : "",
      description: ev.description ?? "",
    });
  }

  async function saveEdit() {
    if (!editId) return;
    await createClient().from("events").update({
      title: (editDraft.title ?? "").toString().trim().slice(0, 200),
      start_at: editDraft.start_at ? new Date(editDraft.start_at).toISOString() : undefined,
      end_at: editDraft.end_at ? new Date(editDraft.end_at as string).toISOString() : null,
      description: (editDraft.description ?? "").toString().trim() || null,
      updated_at: new Date().toISOString(),
    }).eq("id", editId);
    setEditId(null);
    await load();
  }

  async function remove(id: string) {
    await createClient().from("events").delete().eq("id", id);
    await load();
  }

  function shift(n: number) {
    const d = new Date(cursor);
    if (view === "month") d.setMonth(d.getMonth() + n);
    else if (view === "week") d.setDate(d.getDate() + 7 * n);
    else d.setDate(d.getDate() + n);
    setCursor(d);
  }

  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(locale === "ar" ? "ar-EG" : "en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const fmtDay = (d: Date) => d.toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" });

  // Month grid: weeks covering the cursor month.
  const monthGrid = useMemo(() => {
    const first = new Date(Date.UTC(cursor.getFullYear(), cursor.getMonth(), 1));
    const startDay = new Date(first);
    startDay.setDate(1 - ((first.getDay() + 6) % 7)); // Monday start
    const weeks: Date[][] = [];
    const d = new Date(startDay);
    for (let w = 0; w < 6; w++) {
      const week: Date[] = [];
      for (let i = 0; i < 7; i++) { week.push(new Date(d)); d.setDate(d.getDate() + 1); }
      weeks.push(week);
    }
    return weeks;
  }, [cursor]);

  const weekDays = useMemo(() => {
    const d = new Date(cursor);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, i) => { const x = new Date(d); x.setDate(x.getDate() + i); return x; });
  }, [cursor]);

  function eventChip(ev: Event) {
    const conflict = conflicts.has(ev.id);
    return (
      <div key={ev.id} className={`text-xs rounded px-1.5 py-0.5 bg-violet-600/40 truncate ${conflict ? "border border-red-400" : ""}`} title={conflict ? t("conflict") : ev.title}>
        {fmtTime(ev.start_at)} {ev.title}{conflict ? " ⚠" : ""}
      </div>
    );
  }

  function editBlock(ev: Event) {
    return (
      <div key={ev.id} className="card !p-3 flex flex-wrap gap-2 items-center">
        <input className="input !py-1 flex-1 min-w-36" value={editDraft.title ?? ""} onChange={(e) => setEditDraft((d) => ({ ...d, title: e.target.value }))} />
        <input type="datetime-local" className="input !py-1" value={(editDraft.start_at as string) ?? ""} onChange={(e) => setEditDraft((d) => ({ ...d, start_at: e.target.value }))} />
        <input type="datetime-local" className="input !py-1" value={(editDraft.end_at as string) ?? ""} onChange={(e) => setEditDraft((d) => ({ ...d, end_at: e.target.value }))} />
        <button onClick={saveEdit} className="text-violet-400 hover:underline text-sm">{c("save")}</button>
        <button onClick={() => setEditId(null)} className="text-dim hover:underline text-sm">{c("cancel")}</button>
      </div>
    );
  }

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  const shownDays = view === "day" ? [cursor] : view === "week" ? weekDays : [];

  const listEvents = useMemo(() => {
    if (view === "day") {
      return events.filter((ev) => sameDay(new Date(ev.start_at), cursor, tz));
    }
    if (view === "week") {
      const from = weekDays[0];
      const to = new Date(weekDays[6]); to.setDate(to.getDate() + 1);
      return events.filter((ev) => { const d = new Date(ev.start_at); return d >= from && d < to; });
    }
    return events.filter((ev) => { const d = new Date(ev.start_at); return d.getMonth() === cursor.getMonth() && d.getFullYear() === cursor.getFullYear(); });
  }, [events, view, cursor, weekDays]);

  return (
    <main className="min-h-screen p-4 sm:p-6 max-w-6xl mx-auto">
      <header className="flex items-center justify-between mb-6">
        <Link href={`/${locale}/dashboard/`} className="text-2xl font-bold brand-gradient">MINDOS</Link>
        <Link href={`/${locale}/dashboard/`} className="text-sm text-dim hover:underline">{c("back")}</Link>
      </header>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        {conflicts.size > 0 && <span className="text-xs px-2 py-1 rounded-full bg-red-500/20 text-red-300">{conflicts.size / 2} {t("conflicts")}</span>}
        <span className="text-xs text-dim">({tz})</span>
        <div className="ms-auto flex gap-2 items-center">
          <button onClick={() => shift(-1)} className="btn-ghost !py-1 !px-2 text-sm" aria-label={t("prev")}>‹</button>
          <button onClick={() => setCursor(new Date())} className="btn-ghost !py-1 !px-3 text-sm">{t("today")}</button>
          <button onClick={() => shift(1)} className="btn-ghost !py-1 !px-2 text-sm" aria-label={t("next")}>›</button>
          {(["month", "week", "day"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={`text-xs px-3 py-1 rounded-full ${view === v ? "bg-violet-600/50" : "bg-white/10"}`}>{t(`view.${v}`)}</button>
          ))}
          <button onClick={() => setShowForm((v) => !v)} className="btn-primary !py-1.5 !px-3 text-sm">+ {t("add")}</button>
        </div>
      </div>

      <p className="text-sm text-dim mb-3">
        {view === "month"
          ? cursor.toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { month: "long", year: "numeric" })
          : view === "week"
            ? `${fmtDay(weekDays[0])} – ${fmtDay(weekDays[6])}`
            : fmtDay(cursor)}
      </p>

      {showForm && (
        <form onSubmit={add} className="card mb-4 flex flex-wrap gap-2 items-center">
          <input className="input flex-1 min-w-40" placeholder={t("addPlaceholder")} value={title} onChange={(e) => setTitle(e.target.value)} />
          <input type="datetime-local" className="input" value={start} onChange={(e) => setStart(e.target.value)} aria-label={t("start")} />
          <input type="datetime-local" className="input" value={end} onChange={(e) => setEnd(e.target.value)} aria-label={t("end")} />
          <input className="input flex-1 min-w-32" placeholder={t("descPlaceholder")} value={desc} onChange={(e) => setDesc(e.target.value)} />
          <button className="btn-primary" disabled={saving || !title.trim() || !start}>{t("add")}</button>
        </form>
      )}
      {error && <p className="text-red-400 text-sm mb-4">{error}</p>}

      {view === "month" && (
        <div className="grid grid-cols-7 gap-1">
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="text-xs text-dim text-center py-1">
              {new Date(2026, 0, 5 + i).toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { weekday: "short" })}
            </div>
          ))}
          {monthGrid.flat().map((day) => {
            const inMonth = day.getMonth() === cursor.getMonth();
            const isToday = sameDay(day, new Date(), tz);
            return (
              <div key={dayKey(day, tz)} className={`min-h-20 rounded-lg p-1 flex flex-col gap-0.5 ${inMonth ? "bg-white/5" : "bg-white/[0.02] text-dim"} ${isToday ? "ring-1 ring-violet-400" : ""}`}>
                <div className="text-xs text-end px-1">{day.getDate()}</div>
                {eventsOn(day).slice(0, 3).map(eventChip)}
                {tasksOn(day).slice(0, 2).map((x) => (
                  <div key={x.id} className={`text-xs rounded px-1.5 py-0.5 truncate bg-sky-600/30 ${x.status === "done" ? "line-through text-dim" : ""}`}>☑ {x.title}</div>
                ))}
                {(eventsOn(day).length > 3 || tasksOn(day).length > 2) && (
                  <div className="text-[10px] text-dim px-1">+{Math.max(0, eventsOn(day).length - 3) + Math.max(0, tasksOn(day).length - 2)}</div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {(view === "week" || view === "day") && (
        <div className={`grid gap-2 ${view === "week" ? "grid-cols-2 sm:grid-cols-7" : "grid-cols-1"}`}>
          {shownDays.map((day) => (
            <div key={dayKey(day, tz)} className={`card !p-2 min-h-32 ${sameDay(day, new Date(), tz) ? "ring-1 ring-violet-400" : ""}`}>
              <div className="text-xs text-dim mb-2">{fmtDay(day)}</div>
              <div className="flex flex-col gap-1">
                {eventsOn(day).map((ev) => (
                  editId === ev.id ? editBlock(ev) : (
                    <div key={ev.id} className={`text-sm rounded px-2 py-1 bg-violet-600/30 flex items-center gap-1 ${conflicts.has(ev.id) ? "border border-red-400" : ""}`}>
                      <span className="flex-1 truncate">{fmtTime(ev.start_at)} {ev.title}</span>
                      {conflicts.has(ev.id) && <span title={t("conflict")}>⚠</span>}
                      <button onClick={() => startEdit(ev)} className="text-xs text-dim hover:underline">{c("edit")}</button>
                      <button onClick={() => remove(ev.id)} className="text-xs text-dim hover:text-red-400" aria-label={c("delete")}>✕</button>
                    </div>
                  )
                ))}
                {tasksOn(day).map((x) => (
                  <div key={x.id} className={`text-sm rounded px-2 py-1 bg-sky-600/20 ${x.status === "done" ? "line-through text-dim" : ""}`}>☑ {x.title}</div>
                ))}
                {eventsOn(day).length === 0 && tasksOn(day).length === 0 && <p className="text-xs text-dim">{t("emptyDay")}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      <h2 className="text-sm font-semibold text-dim mt-6 mb-2">{t("allEvents")}</h2>
      <div className="flex flex-col gap-2">
        {listEvents.length === 0 && <p className="text-dim text-sm">{t("empty")}</p>}
        {listEvents.map((ev) => (
          editId === ev.id ? editBlock(ev) : (
            <div key={ev.id} className={`card !p-3 flex flex-wrap items-center gap-2 ${conflicts.has(ev.id) ? "border-red-400" : ""}`}>
              <span className="flex-1">{ev.title}</span>
              <span className="text-sm text-dim">
                {new Date(ev.start_at).toLocaleString(locale === "ar" ? "ar-EG" : "en-GB", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                {ev.end_at && ` → ${fmtTime(ev.end_at)}`}
              </span>
              {conflicts.has(ev.id) && <span className="text-xs text-red-400">⚠ {t("conflict")}</span>}
              <button onClick={() => startEdit(ev)} className="text-dim hover:underline text-xs">{c("edit")}</button>
              <button onClick={() => remove(ev.id)} className="text-dim hover:text-red-400 text-xs" aria-label={c("delete")}>✕</button>
            </div>
          )
        ))}
      </div>
    </main>
  );
}
