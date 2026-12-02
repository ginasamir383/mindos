"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Task = {
  id: string;
  title: string;
  description: string | null;
  status: "todo" | "in_progress" | "done" | "deferred" | "cancelled";
  priority: "low" | "medium" | "high" | "urgent";
  domain: string | null;
  due_at: string | null;
  recurrence: { freq?: "daily" | "weekly" | "monthly" } | null;
  parent_task_id: string | null;
  project_id: string | null;
  goal_id: string | null;
  completed_at: string | null;
  created_at: string;
};
type Goal = { id: string; title: string };
type Project = { id: string; name: string };

const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
const PRIORITY_STYLE: Record<string, string> = {
  low: "bg-slate-500/30 text-slate-300",
  medium: "bg-sky-500/30 text-sky-300",
  high: "bg-amber-500/30 text-amber-300",
  urgent: "bg-red-500/30 text-red-300",
};
const COLUMNS = ["todo", "in_progress", "done"] as const;

export default function TasksPage() {
  const c = useTranslations("common");
  const t = useTranslations("tasks");
  const locale = useLocale();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [view, setView] = useState<"list" | "kanban">("list");
  const [showDone, setShowDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // add form
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState<string>("medium");
  const [domain, setDomain] = useState("");
  const [freq, setFreq] = useState("");
  const [goalId, setGoalId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [parentId, setParentId] = useState("");

  // edit state
  const [editId, setEditId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<Task>>({});

  async function load() {
    const supabase = createClient();
    const [{ data: tk }, { data: gl }, { data: pj }] = await Promise.all([
      supabase.from("tasks").select("*").neq("status", "cancelled")
        .order("due_at", { nullsFirst: false }).order("created_at", { ascending: false }),
      supabase.from("goals").select("id,title").eq("status", "active"),
      supabase.from("projects").select("id,name").eq("status", "active"),
    ]);
    setTasks((tk ?? []) as Task[]);
    setGoals(gl ?? []);
    setProjects(pj ?? []);
  }

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace(`/${locale}/login/`); return; }
      setUserId(user.id);
      await load();
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, router]);

  const now = Date.now();
  const isOverdue = (task: Task) =>
    task.due_at && task.status !== "done" && new Date(task.due_at).getTime() < now;

  const parents = useMemo(() => tasks.filter((x) => !x.parent_task_id), [tasks]);
  const subtasksOf = (id: string) => tasks.filter((x) => x.parent_task_id === id);
  const visibleParents = useMemo(() => {
    let list = parents;
    if (!showDone) list = list.filter((x) => x.status !== "done");
    return list;
  }, [parents, showDone]);
  const overdueCount = tasks.filter(isOverdue).length;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError("");
    const supabase = createClient();
    const { error: err } = await supabase.from("tasks").insert({
      user_id: userId,
      title: title.trim().slice(0, 200),
      due_at: due ? new Date(due).toISOString() : null,
      priority,
      domain: domain.trim() || null,
      recurrence: freq ? { freq } : null,
      goal_id: goalId || null,
      project_id: projectId || null,
      parent_task_id: parentId || null,
      source: "manual",
    });
    if (err) setError(err.message);
    setTitle(""); setDue(""); setPriority("medium"); setDomain(""); setFreq("");
    setGoalId(""); setProjectId(""); setParentId("");
    await load();
    setSaving(false);
  }

  function nextOccurrence(task: Task): string | null {
    if (!task.recurrence?.freq || !task.due_at) return null;
    const d = new Date(task.due_at);
    if (task.recurrence.freq === "daily") d.setDate(d.getDate() + 1);
    else if (task.recurrence.freq === "weekly") d.setDate(d.getDate() + 7);
    else if (task.recurrence.freq === "monthly") d.setMonth(d.getMonth() + 1);
    return d.toISOString();
  }

  async function toggle(task: Task) {
    const supabase = createClient();
    const done = task.status !== "done";
    await supabase.from("tasks").update({
      status: done ? "done" : "todo",
      completed_at: done ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq("id", task.id);
    // Recurring tasks spawn their next occurrence when completed.
    if (done) {
      const next = nextOccurrence(task);
      if (next) {
        await supabase.from("tasks").insert({
          user_id: userId, title: task.title, description: task.description,
          priority: task.priority, domain: task.domain, recurrence: task.recurrence,
          goal_id: task.goal_id, project_id: task.project_id,
          due_at: next, source: "manual",
        });
      }
    }
    await load();
  }

  async function setStatus(task: Task, status: Task["status"]) {
    const supabase = createClient();
    await supabase.from("tasks").update({
      status,
      completed_at: status === "done" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    }).eq("id", task.id);
    if (status === "done") {
      const next = nextOccurrence(task);
      if (next) {
        await supabase.from("tasks").insert({
          user_id: userId, title: task.title, description: task.description,
          priority: task.priority, domain: task.domain, recurrence: task.recurrence,
          goal_id: task.goal_id, project_id: task.project_id, due_at: next, source: "manual",
        });
      }
    }
    await load();
  }

  async function remove(id: string) {
    const supabase = createClient();
    await supabase.from("tasks").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", id);
    await load();
  }

  function startEdit(task: Task) {
    setEditId(task.id);
    setEditDraft({
      title: task.title,
      due_at: task.due_at ? task.due_at.slice(0, 16) : "",
      priority: task.priority,
      domain: task.domain ?? "",
      status: task.status,
    } as Partial<Task>);
  }

  async function saveEdit() {
    if (!editId) return;
    const supabase = createClient();
    await supabase.from("tasks").update({
      title: (editDraft.title ?? "").toString().trim().slice(0, 200),
      due_at: editDraft.due_at ? new Date(editDraft.due_at).toISOString() : null,
      priority: editDraft.priority,
      domain: (editDraft.domain ?? "").toString().trim() || null,
      status: editDraft.status,
      updated_at: new Date().toISOString(),
    }).eq("id", editId);
    setEditId(null);
    await load();
  }

  function fmtDue(task: Task) {
    if (!task.due_at) return null;
    const d = new Date(task.due_at);
    const s = d.toLocaleString(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    return <span className={isOverdue(task) ? "text-red-400" : "text-dim"}>{s}{isOverdue(task) ? ` · ${t("overdue")}` : ""}</span>;
  }

  function taskRow(task: Task, isSub = false) {
    const subs = subtasksOf(task.id);
    return (
      <div key={task.id} className={isSub ? "ms-6" : ""}>
        <div className={`card !p-3 flex flex-wrap items-center gap-2 ${isOverdue(task) ? "border-red-500/50" : ""}`}>
          <input
            type="checkbox"
            checked={task.status === "done"}
            onChange={() => toggle(task)}
            className="w-4 h-4 accent-violet-500 shrink-0"
            aria-label={t("markDone")}
          />
          {editId === task.id ? (
            <div className="flex flex-wrap gap-2 flex-1 items-center">
              <input className="input !py-1 flex-1 min-w-40" value={editDraft.title ?? ""}
                onChange={(e) => setEditDraft((d) => ({ ...d, title: e.target.value }))} />
              <input type="datetime-local" className="input !py-1" value={(editDraft.due_at as string) ?? ""}
                onChange={(e) => setEditDraft((d) => ({ ...d, due_at: e.target.value }))} />
              <select className="input !py-1" value={editDraft.priority}
                onChange={(e) => setEditDraft((d) => ({ ...d, priority: e.target.value as Task["priority"] }))}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}
              </select>
              <select className="input !py-1" value={editDraft.status}
                onChange={(e) => setEditDraft((d) => ({ ...d, status: e.target.value as Task["status"] }))}>
                {(["todo", "in_progress", "done", "deferred"] as const).map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
              </select>
              <input className="input !py-1 w-28" placeholder={t("domainPlaceholder")} value={(editDraft.domain as string) ?? ""}
                onChange={(e) => setEditDraft((d) => ({ ...d, domain: e.target.value }))} />
              <button onClick={saveEdit} className="text-violet-400 hover:underline text-sm">{c("save")}</button>
              <button onClick={() => setEditId(null)} className="text-dim hover:underline text-sm">{c("cancel")}</button>
            </div>
          ) : (
            <>
              <span className={`flex-1 min-w-32 ${task.status === "done" ? "line-through text-dim" : ""}`}>{task.title}</span>
              {task.recurrence?.freq && <span className="text-xs text-dim">↻ {t(`recurrence.${task.recurrence.freq}`)}</span>}
              {task.domain && <span className="text-xs px-2 py-0.5 rounded-full bg-white/10 text-dim">{task.domain}</span>}
              <span className={`text-xs px-2 py-0.5 rounded-full ${PRIORITY_STYLE[task.priority]}`}>{t(`priority.${task.priority}`)}</span>
              {fmtDue(task)}
              {task.status !== "done" && (
                <select
                  value={task.status}
                  onChange={(e) => setStatus(task, e.target.value as Task["status"])}
                  className="text-xs bg-white/10 rounded px-1 py-0.5"
                  aria-label={t("changeStatus")}
                >
                  <option value="todo">{t("status.todo")}</option>
                  <option value="in_progress">{t("status.in_progress")}</option>
                  <option value="deferred">{t("status.deferred")}</option>
                  <option value="done">{t("status.done")}</option>
                </select>
              )}
              <button onClick={() => startEdit(task)} className="text-dim hover:underline text-xs">{c("edit")}</button>
              <button onClick={() => remove(task.id)} className="text-dim hover:text-red-400 text-xs" aria-label={c("delete")}>✕</button>
            </>
          )}
        </div>
        {subs.filter((s) => showDone || s.status !== "done").map((s) => taskRow(s, true))}
        {!isSub && (
          <SubtaskAdder parentId={task.id} userId={userId} onAdded={load} label={t("addSubtask")} />
        )}
      </div>
    );
  }

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  return (
    <main className="min-h-screen p-4 sm:p-6 max-w-5xl mx-auto">
      <header className="flex items-center justify-between mb-6">
        <Link href={`/${locale}/dashboard/`} className="text-2xl font-bold brand-gradient">MINDOS</Link>
        <Link href={`/${locale}/dashboard/`} className="text-sm text-dim hover:underline">{c("back")}</Link>
      </header>

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        {overdueCount > 0 && <span className="text-xs px-2 py-1 rounded-full bg-red-500/20 text-red-300">{overdueCount} {t("overdue")}</span>}
        <div className="ms-auto flex gap-2 items-center">
          <label className="text-xs text-dim flex items-center gap-1">
            <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} className="accent-violet-500" />
            {t("showDone")}
          </label>
          <button onClick={() => setView("list")} className={`text-xs px-3 py-1 rounded-full ${view === "list" ? "bg-violet-600/50" : "bg-white/10"}`}>{t("viewList")}</button>
          <button onClick={() => setView("kanban")} className={`text-xs px-3 py-1 rounded-full ${view === "kanban" ? "bg-violet-600/50" : "bg-white/10"}`}>{t("viewKanban")}</button>
        </div>
      </div>

      <form onSubmit={add} className="card mb-6 flex flex-wrap gap-2 items-center">
        <input className="input flex-1 min-w-48" placeholder={t("addPlaceholder")} value={title} onChange={(e) => setTitle(e.target.value)} />
        <input type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} aria-label={t("dueDate")} />
        <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label={t("priorityLabel")}>
          {PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}
        </select>
        <input className="input w-28" placeholder={t("domainPlaceholder")} value={domain} onChange={(e) => setDomain(e.target.value)} />
        <select className="input" value={freq} onChange={(e) => setFreq(e.target.value)} aria-label={t("recurrenceLabel")}>
          <option value="">{t("recurrence.none")}</option>
          <option value="daily">{t("recurrence.daily")}</option>
          <option value="weekly">{t("recurrence.weekly")}</option>
          <option value="monthly">{t("recurrence.monthly")}</option>
        </select>
        {goals.length > 0 && (
          <select className="input" value={goalId} onChange={(e) => setGoalId(e.target.value)} aria-label={t("linkGoal")}>
            <option value="">{t("noGoal")}</option>
            {goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
          </select>
        )}
        {projects.length > 0 && (
          <select className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label={t("linkProject")}>
            <option value="">{t("noProject")}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {parents.length > 0 && (
          <select className="input" value={parentId} onChange={(e) => setParentId(e.target.value)} aria-label={t("subtaskOf")}>
            <option value="">{t("noParent")}</option>
            {parents.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        )}
        <button className="btn-primary" disabled={saving || !title.trim()}>{t("add")}</button>
      </form>
      {error && <p className="text-red-400 text-sm mb-4">{error}</p>}

      {view === "list" ? (
        <div className="flex flex-col gap-2">
          {visibleParents.length === 0 && <p className="text-dim text-sm text-center py-8">{t("empty")}</p>}
          {visibleParents.map((task) => taskRow(task))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {COLUMNS.map((col) => (
            <div key={col} className="card !p-3">
              <h2 className="text-sm font-semibold mb-3 text-dim">{t(`status.${col}`)} ({parents.filter((x) => x.status === col).length})</h2>
              <div className="flex flex-col gap-2">
                {parents.filter((x) => x.status === col).map((task) => (
                  <div key={task.id} className={`bg-white/5 rounded-lg p-2 text-sm ${isOverdue(task) ? "border border-red-500/50" : ""}`}>
                    <div className="flex items-start gap-2">
                      <input type="checkbox" checked={false} onChange={() => toggle(task)} className="w-4 h-4 accent-violet-500 mt-0.5" aria-label={t("markDone")} />
                      <div className="flex-1">
                        <div>{task.title}</div>
                        <div className="flex flex-wrap gap-1 mt-1 items-center">
                          <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${PRIORITY_STYLE[task.priority]}`}>{t(`priority.${task.priority}`)}</span>
                          {fmtDue(task)}
                        </div>
                      </div>
                      <select
                        value={task.status}
                        onChange={(e) => setStatus(task, e.target.value as Task["status"])}
                        className="text-[10px] bg-white/10 rounded px-1 py-0.5"
                        aria-label={t("changeStatus")}
                      >
                        <option value="todo">{t("status.todo")}</option>
                        <option value="in_progress">{t("status.in_progress")}</option>
                        <option value="deferred">{t("status.deferred")}</option>
                        <option value="done">{t("status.done")}</option>
                      </select>
                    </div>
                  </div>
                ))}
                {parents.filter((x) => x.status === col).length === 0 && <p className="text-xs text-dim">{t("emptyColumn")}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}

function SubtaskAdder({ parentId, userId, onAdded, label }: { parentId: string; userId: string; onAdded: () => Promise<void>; label: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const supabase = createClient();
    await supabase.from("tasks").insert({ user_id: userId, title: text.trim().slice(0, 200), parent_task_id: parentId, source: "manual" });
    setText("");
    setOpen(false);
    await onAdded();
  }
  if (!open) return <button onClick={() => setOpen(true)} className="text-xs text-dim hover:underline ms-8 mt-1">+ {label}</button>;
  return (
    <form onSubmit={add} className="flex gap-2 ms-8 mt-1">
      <input className="input !py-1 text-sm flex-1" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      <button className="text-violet-400 text-sm hover:underline">{label}</button>
    </form>
  );
}
