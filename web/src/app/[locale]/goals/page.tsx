"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Goal = {
  id: string;
  title: string;
  type: string;
  description: string | null;
  target_date: string | null;
  status: "active" | "paused" | "achieved" | "dropped";
  progress_pct: number;
};
type Milestone = {
  id: string;
  goal_id: string;
  title: string;
  due_at: string | null;
  status: "pending" | "done" | "skipped";
  sort_order: number;
};

const TYPES = ["educational", "career", "financial", "personal", "health", "social", "creative"] as const;

export default function GoalsPage() {
  const c = useTranslations("common");
  const t = useTranslations("goals");
  const locale = useLocale();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState("");
  const [goals, setGoals] = useState<Goal[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [title, setTitle] = useState("");
  const [type, setType] = useState<string>("personal");
  const [target, setTarget] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [openGoal, setOpenGoal] = useState<string | null>(null);
  const [msTitle, setMsTitle] = useState("");
  const [msDue, setMsDue] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<Goal>>({});

  async function load() {
    const supabase = createClient();
    const [{ data: g }, { data: m }] = await Promise.all([
      supabase.from("goals").select("*").order("created_at", { ascending: false }),
      supabase.from("goal_milestones").select("*").order("sort_order"),
    ]);
    setGoals((g ?? []) as Goal[]);
    setMilestones((m ?? []) as Milestone[]);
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

  async function addGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    setError("");
    const { error: err } = await createClient().from("goals").insert({
      user_id: userId, title: title.trim().slice(0, 200), type,
      target_date: target || null,
    });
    if (err) setError(err.message);
    setTitle(""); setType("personal"); setTarget(""); setShowForm(false);
    await load();
    setSaving(false);
  }

  async function setProgress(goal: Goal, pct: number) {
    const supabase = createClient();
    const status = pct >= 100 ? "achieved" : goal.status === "achieved" ? "active" : goal.status;
    await supabase.from("goals").update({ progress_pct: pct, status, updated_at: new Date().toISOString() }).eq("id", goal.id);
    await load();
  }

  async function setGoalStatus(goal: Goal, status: Goal["status"]) {
    await createClient().from("goals").update({ status, updated_at: new Date().toISOString() }).eq("id", goal.id);
    await load();
  }

  async function removeGoal(id: string) {
    await createClient().from("goals").delete().eq("id", id);
    await load();
  }

  async function addMilestone(goalId: string, e: React.FormEvent) {
    e.preventDefault();
    if (!msTitle.trim()) return;
    const existing = milestones.filter((m) => m.goal_id === goalId).length;
    await createClient().from("goal_milestones").insert({
      goal_id: goalId, user_id: userId, title: msTitle.trim().slice(0, 200),
      due_at: msDue || null, sort_order: existing,
    });
    setMsTitle(""); setMsDue("");
    await load();
  }

  async function toggleMilestone(ms: Milestone) {
    const status = ms.status === "done" ? "pending" : "done";
    await createClient().from("goal_milestones").update({ status }).eq("id", ms.id);
    // Recompute goal progress from milestones when it has any.
    const goalMs = milestones.filter((m) => m.goal_id === ms.goal_id);
    if (goalMs.length) {
      const doneCount = goalMs.filter((m) => (m.id === ms.id ? status : m.status) === "done").length;
      const pct = Math.round((doneCount / goalMs.length) * 100);
      const goal = goals.find((g) => g.id === ms.goal_id);
      if (goal) {
        await createClient().from("goals").update({
          progress_pct: pct,
          status: pct >= 100 ? "achieved" : goal.status === "achieved" ? "active" : goal.status,
          updated_at: new Date().toISOString(),
        }).eq("id", goal.id);
      }
    }
    await load();
  }

  function startEdit(goal: Goal) {
    setEditId(goal.id);
    setEditDraft({ title: goal.title, type: goal.type, target_date: goal.target_date ?? "", status: goal.status });
  }

  async function saveEdit() {
    if (!editId) return;
    await createClient().from("goals").update({
      title: (editDraft.title ?? "").toString().trim().slice(0, 200),
      type: editDraft.type,
      target_date: editDraft.target_date || null,
      status: editDraft.status,
      updated_at: new Date().toISOString(),
    }).eq("id", editId);
    setEditId(null);
    await load();
  }

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  const active = goals.filter((g) => g.status !== "dropped");

  return (
    <main className="min-h-screen p-4 sm:p-6 max-w-5xl mx-auto">
      <header className="flex items-center justify-between mb-6">
        <Link href={`/${locale}/dashboard/`} className="text-2xl font-bold brand-gradient">MINDOS</Link>
        <Link href={`/${locale}/dashboard/`} className="text-sm text-dim hover:underline">{c("back")}</Link>
      </header>

      <div className="flex items-center gap-3 mb-4">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <button onClick={() => setShowForm((v) => !v)} className="btn-primary !py-1.5 !px-3 text-sm ms-auto">+ {t("add")}</button>
      </div>

      {showForm && (
        <form onSubmit={addGoal} className="card mb-6 flex flex-wrap gap-2 items-center">
          <input className="input flex-1 min-w-48" placeholder={t("addPlaceholder")} value={title} onChange={(e) => setTitle(e.target.value)} />
          <select className="input" value={type} onChange={(e) => setType(e.target.value)} aria-label={t("typeLabel")}>
            {TYPES.map((ty) => <option key={ty} value={ty}>{t(`type.${ty}`)}</option>)}
          </select>
          <input type="date" className="input" value={target} onChange={(e) => setTarget(e.target.value)} aria-label={t("targetDate")} />
          <button className="btn-primary" disabled={saving || !title.trim()}>{t("add")}</button>
        </form>
      )}
      {error && <p className="text-red-400 text-sm mb-4">{error}</p>}

      {active.length === 0 && <p className="text-dim text-sm text-center py-8">{t("empty")}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {active.map((goal) => {
          const ms = milestones.filter((m) => m.goal_id === goal.id);
          const open = openGoal === goal.id;
          return (
            <div key={goal.id} className="card">
              {editId === goal.id ? (
                <div className="flex flex-wrap gap-2 items-center">
                  <input className="input !py-1 flex-1 min-w-40" value={editDraft.title ?? ""} onChange={(e) => setEditDraft((d) => ({ ...d, title: e.target.value }))} />
                  <select className="input !py-1" value={editDraft.type} onChange={(e) => setEditDraft((d) => ({ ...d, type: e.target.value }))}>
                    {TYPES.map((ty) => <option key={ty} value={ty}>{t(`type.${ty}`)}</option>)}
                  </select>
                  <input type="date" className="input !py-1" value={(editDraft.target_date as string) ?? ""} onChange={(e) => setEditDraft((d) => ({ ...d, target_date: e.target.value }))} />
                  <select className="input !py-1" value={editDraft.status} onChange={(e) => setEditDraft((d) => ({ ...d, status: e.target.value as Goal["status"] }))}>
                    {(["active", "paused", "achieved", "dropped"] as const).map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
                  </select>
                  <button onClick={saveEdit} className="text-violet-400 hover:underline text-sm">{c("save")}</button>
                  <button onClick={() => setEditId(null)} className="text-dim hover:underline text-sm">{c("cancel")}</button>
                </div>
              ) : (
                <>
                  <div className="flex items-start gap-2">
                    <div className="flex-1">
                      <h2 className="font-semibold">{goal.title}</h2>
                      <p className="text-xs text-dim mt-0.5">
                        {t(`type.${goal.type}`)}
                        {goal.target_date && ` · ${t("target")}: ${new Date(goal.target_date).toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short", year: "numeric" })}`}
                        {goal.status !== "active" && ` · ${t(`status.${goal.status}`)}`}
                      </p>
                    </div>
                    <button onClick={() => startEdit(goal)} className="text-dim hover:underline text-xs">{c("edit")}</button>
                    <button onClick={() => removeGoal(goal.id)} className="text-dim hover:text-red-400 text-xs" aria-label={c("delete")}>✕</button>
                  </div>
                  <div className="flex items-center gap-2 mt-3">
                    <input
                      type="range" min={0} max={100} step={5} value={goal.progress_pct}
                      onChange={(e) => setProgress(goal, Number(e.target.value))}
                      className="flex-1 accent-violet-500"
                      aria-label={t("progress")}
                    />
                    <span className="text-sm text-dim w-10 text-end">{goal.progress_pct}%</span>
                  </div>
                  <div className="flex gap-3 mt-2 text-xs">
                    <button onClick={() => setOpenGoal(open ? null : goal.id)} className="text-violet-400 hover:underline">
                      {t("milestones")} ({ms.filter((m) => m.status === "done").length}/{ms.length})
                    </button>
                    {goal.status === "active" && <button onClick={() => setGoalStatus(goal, "paused")} className="text-dim hover:underline">{t("pause")}</button>}
                    {goal.status === "paused" && <button onClick={() => setGoalStatus(goal, "active")} className="text-dim hover:underline">{t("resume")}</button>}
                  </div>
                  {open && (
                    <div className="mt-3 border-t border-white/10 pt-3 flex flex-col gap-2">
                      {ms.map((m) => (
                        <label key={m.id} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={m.status === "done"} onChange={() => toggleMilestone(m)} className="w-4 h-4 accent-violet-500" />
                          <span className={m.status === "done" ? "line-through text-dim" : ""}>{m.title}</span>
                          {m.due_at && <span className="text-xs text-dim">{new Date(m.due_at).toLocaleDateString(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short" })}</span>}
                        </label>
                      ))}
                      <form onSubmit={(e) => addMilestone(goal.id, e)} className="flex gap-2 mt-1">
                        <input className="input !py-1 text-sm flex-1" placeholder={t("addMilestone")} value={msTitle} onChange={(e) => setMsTitle(e.target.value)} />
                        <input type="date" className="input !py-1 text-sm" value={msDue} onChange={(e) => setMsDue(e.target.value)} />
                        <button className="text-violet-400 text-sm hover:underline">{t("addMilestoneBtn")}</button>
                      </form>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </main>
  );
}
