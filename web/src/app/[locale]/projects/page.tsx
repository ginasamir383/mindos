"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Project = {
  id: string;
  name: string;
  description: string | null;
  final_goal: string | null;
  status: "active" | "on_hold" | "completed" | "archived";
  progress_pct: number;
  deadline: string | null;
  decision_log: { text: string; at: string }[];
  risks: { title: string; level: string; at: string }[];
};
type Phase = { id: string; project_id: string; title: string; sort_order: number; status: "pending" | "in_progress" | "done"; due_at: string | null };
type Note = { id: string; project_id: string; content: string; created_at: string };

const STATUSES = ["active", "on_hold", "completed", "archived"] as const;
const RISK_LEVELS = ["low", "medium", "high"] as const;

export default function ProjectsPage() {
  const c = useTranslations("common");
  const t = useTranslations("projects");
  const locale = useLocale();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [phases, setPhases] = useState<Phase[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [finalGoal, setFinalGoal] = useState("");
  const [deadline, setDeadline] = useState("");
  const [showForm, setShowForm] = useState(false);

  const [phaseTitle, setPhaseTitle] = useState("");
  const [noteText, setNoteText] = useState("");
  const [decisionText, setDecisionText] = useState("");
  const [riskTitle, setRiskTitle] = useState("");
  const [riskLevel, setRiskLevel] = useState<string>("medium");

  async function load() {
    const supabase = createClient();
    const [{ data: p }, { data: ph }, { data: n }] = await Promise.all([
      supabase.from("projects").select("*").neq("status", "archived").order("created_at", { ascending: false }),
      supabase.from("project_phases").select("*").order("sort_order"),
      supabase.from("project_notes").select("*").order("created_at", { ascending: false }).limit(50),
    ]);
    setProjects((p ?? []) as Project[]);
    setPhases((ph ?? []) as Phase[]);
    setNotes((n ?? []) as Note[]);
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

  async function addProject(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    setError("");
    const { error: err } = await createClient().from("projects").insert({
      user_id: userId, name: name.trim().slice(0, 120),
      final_goal: finalGoal.trim() || null, deadline: deadline || null,
    });
    if (err) setError(err.message);
    setName(""); setFinalGoal(""); setDeadline(""); setShowForm(false);
    await load();
    setSaving(false);
  }

  async function patchProject(p: Project, patch: Partial<Project>) {
    await createClient().from("projects").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", p.id);
    await load();
  }

  async function removeProject(id: string) {
    await createClient().from("projects").update({ status: "archived", updated_at: new Date().toISOString() }).eq("id", id);
    if (openId === id) setOpenId(null);
    await load();
  }

  async function addPhase(projectId: string, e: React.FormEvent) {
    e.preventDefault();
    if (!phaseTitle.trim()) return;
    const count = phases.filter((p) => p.project_id === projectId).length;
    await createClient().from("project_phases").insert({
      project_id: projectId, user_id: userId, title: phaseTitle.trim().slice(0, 200), sort_order: count,
    });
    setPhaseTitle("");
    await load();
  }

  async function advancePhase(ph: Phase) {
    const next = ph.status === "pending" ? "in_progress" : ph.status === "in_progress" ? "done" : "pending";
    await createClient().from("project_phases").update({ status: next }).eq("id", ph.id);
    // Project progress follows its phases when it has any.
    const projPhases = phases.filter((p) => p.project_id === ph.project_id);
    const doneCount = projPhases.filter((p) => (p.id === ph.id ? next : p.status) === "done").length;
    if (projPhases.length) {
      await createClient().from("projects").update({
        progress_pct: Math.round((doneCount / projPhases.length) * 100),
        updated_at: new Date().toISOString(),
      }).eq("id", ph.project_id);
    }
    await load();
  }

  async function addNote(projectId: string, e: React.FormEvent) {
    e.preventDefault();
    if (!noteText.trim()) return;
    await createClient().from("project_notes").insert({ project_id: projectId, user_id: userId, content: noteText.trim().slice(0, 2000) });
    setNoteText("");
    await load();
  }

  async function addDecision(p: Project, e: React.FormEvent) {
    e.preventDefault();
    if (!decisionText.trim()) return;
    const log = [...(p.decision_log ?? []), { text: decisionText.trim().slice(0, 500), at: new Date().toISOString() }];
    await patchProject(p, { decision_log: log });
    setDecisionText("");
  }

  async function addRisk(p: Project, e: React.FormEvent) {
    e.preventDefault();
    if (!riskTitle.trim()) return;
    const risks = [...(p.risks ?? []), { title: riskTitle.trim().slice(0, 200), level: riskLevel, at: new Date().toISOString() }];
    await patchProject(p, { risks });
    setRiskTitle(""); setRiskLevel("medium");
  }

  async function removeRisk(p: Project, idx: number) {
    const risks = (p.risks ?? []).filter((_, i) => i !== idx);
    await patchProject(p, { risks });
  }

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  const open = projects.find((p) => p.id === openId);

  return (
    <main className="min-h-screen p-4 sm:p-6 max-w-5xl mx-auto">
      <header className="flex items-center justify-between mb-6">
        <Link href={`/${locale}/dashboard/`} className="text-2xl font-bold brand-gradient">MINDOS</Link>
        <Link href={`/${locale}/dashboard/`} className="text-sm text-dim hover:underline">{c("back")}</Link>
      </header>

      {!open ? (
        <>
          <div className="flex items-center gap-3 mb-4">
            <h1 className="text-xl font-semibold">{t("title")}</h1>
            <button onClick={() => setShowForm((v) => !v)} className="btn-primary !py-1.5 !px-3 text-sm ms-auto">+ {t("add")}</button>
          </div>
          {showForm && (
            <form onSubmit={addProject} className="card mb-6 flex flex-wrap gap-2 items-center">
              <input className="input flex-1 min-w-40" placeholder={t("namePlaceholder")} value={name} onChange={(e) => setName(e.target.value)} />
              <input className="input flex-1 min-w-40" placeholder={t("finalGoalPlaceholder")} value={finalGoal} onChange={(e) => setFinalGoal(e.target.value)} />
              <input type="date" className="input" value={deadline} onChange={(e) => setDeadline(e.target.value)} aria-label={t("deadline")} />
              <button className="btn-primary" disabled={saving || !name.trim()}>{t("add")}</button>
            </form>
          )}
          {error && <p className="text-red-400 text-sm mb-4">{error}</p>}
          {projects.length === 0 && <p className="text-dim text-sm text-center py-8">{t("empty")}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {projects.map((p) => (
              <button key={p.id} onClick={() => setOpenId(p.id)} className="card text-start">
                <div className="flex items-start gap-2">
                  <h2 className="font-semibold flex-1">{p.name}</h2>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-white/10 text-dim">{t(`status.${p.status}`)}</span>
                </div>
                {p.final_goal && <p className="text-xs text-dim mt-1">{p.final_goal}</p>}
                <div className="flex items-center gap-2 mt-3">
                  <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div className="h-full bg-violet-500" style={{ width: `${p.progress_pct}%` }} />
                  </div>
                  <span className="text-xs text-dim">{p.progress_pct}%</span>
                </div>
                {p.deadline && <p className="text-xs text-dim mt-1">{t("deadline")}: {p.deadline}</p>}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <button onClick={() => setOpenId(null)} className="text-sm text-dim hover:underline mb-3">← {t("allProjects")}</button>
          <div className="card mb-4">
            <div className="flex flex-wrap items-start gap-3">
              <div className="flex-1 min-w-48">
                <h1 className="text-xl font-semibold">{open.name}</h1>
                {open.final_goal && <p className="text-sm text-dim mt-1">{open.final_goal}</p>}
                {open.deadline && <p className="text-xs text-dim mt-1">{t("deadline")}: {open.deadline}</p>}
              </div>
              <select value={open.status} onChange={(e) => patchProject(open, { status: e.target.value as Project["status"] })} className="input !py-1 text-sm" aria-label={t("statusLabel")}>
                {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
              </select>
              <button onClick={() => removeProject(open.id)} className="text-dim hover:text-red-400 text-sm">{t("archive")}</button>
            </div>
            <div className="flex items-center gap-2 mt-3">
              <input type="range" min={0} max={100} step={5} value={open.progress_pct}
                onChange={(e) => patchProject(open, { progress_pct: Number(e.target.value) })}
                className="flex-1 accent-violet-500" aria-label={t("progress")} />
              <span className="text-sm text-dim w-10 text-end">{open.progress_pct}%</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <section className="card">
              <h2 className="font-semibold mb-3">{t("phases")}</h2>
              <div className="flex flex-col gap-2">
                {phases.filter((p) => p.project_id === open.id).map((ph) => (
                  <button key={ph.id} onClick={() => advancePhase(ph)} className="flex items-center gap-2 text-sm text-start hover:bg-white/5 rounded px-1 py-0.5">
                    <span className={ph.status === "done" ? "text-emerald-400" : ph.status === "in_progress" ? "text-amber-400" : "text-dim"}>
                      {ph.status === "done" ? "●" : ph.status === "in_progress" ? "◐" : "○"}
                    </span>
                    <span className={ph.status === "done" ? "line-through text-dim" : ""}>{ph.title}</span>
                  </button>
                ))}
                {phases.filter((p) => p.project_id === open.id).length === 0 && <p className="text-xs text-dim">{t("noPhases")}</p>}
                <form onSubmit={(e) => addPhase(open.id, e)} className="flex gap-2 mt-1">
                  <input className="input !py-1 text-sm flex-1" placeholder={t("addPhase")} value={phaseTitle} onChange={(e) => setPhaseTitle(e.target.value)} />
                  <button className="text-violet-400 text-sm hover:underline">{t("addBtn")}</button>
                </form>
              </div>
            </section>

            <section className="card">
              <h2 className="font-semibold mb-3">{t("notes")}</h2>
              <div className="flex flex-col gap-2 max-h-56 overflow-y-auto">
                {notes.filter((n) => n.project_id === open.id).map((n) => (
                  <div key={n.id} className="text-sm bg-white/5 rounded-lg p-2">
                    <p className="whitespace-pre-wrap">{n.content}</p>
                    <p className="text-[10px] text-dim mt-1">{new Date(n.created_at).toLocaleString(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
                  </div>
                ))}
                {notes.filter((n) => n.project_id === open.id).length === 0 && <p className="text-xs text-dim">{t("noNotes")}</p>}
              </div>
              <form onSubmit={(e) => addNote(open.id, e)} className="flex gap-2 mt-2">
                <input className="input !py-1 text-sm flex-1" placeholder={t("addNote")} value={noteText} onChange={(e) => setNoteText(e.target.value)} />
                <button className="text-violet-400 text-sm hover:underline">{t("addBtn")}</button>
              </form>
            </section>

            <section className="card">
              <h2 className="font-semibold mb-3">{t("decisions")}</h2>
              <div className="flex flex-col gap-2 max-h-56 overflow-y-auto">
                {(open.decision_log ?? []).map((d, i) => (
                  <div key={i} className="text-sm bg-white/5 rounded-lg p-2">
                    <p>{d.text}</p>
                    <p className="text-[10px] text-dim mt-1">{new Date(d.at).toLocaleString(locale === "ar" ? "ar-EG" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
                  </div>
                ))}
                {(open.decision_log ?? []).length === 0 && <p className="text-xs text-dim">{t("noDecisions")}</p>}
              </div>
              <form onSubmit={(e) => addDecision(open, e)} className="flex gap-2 mt-2">
                <input className="input !py-1 text-sm flex-1" placeholder={t("addDecision")} value={decisionText} onChange={(e) => setDecisionText(e.target.value)} />
                <button className="text-violet-400 text-sm hover:underline">{t("addBtn")}</button>
              </form>
            </section>

            <section className="card">
              <h2 className="font-semibold mb-3">{t("risks")}</h2>
              <div className="flex flex-col gap-2">
                {(open.risks ?? []).map((r, i) => (
                  <div key={i} className="text-sm bg-white/5 rounded-lg p-2 flex items-center gap-2">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${r.level === "high" ? "bg-red-500/30 text-red-300" : r.level === "medium" ? "bg-amber-500/30 text-amber-300" : "bg-slate-500/30 text-slate-300"}`}>{t(`risk.${r.level}`)}</span>
                    <span className="flex-1">{r.title}</span>
                    <button onClick={() => removeRisk(open, i)} className="text-xs text-dim hover:text-red-400" aria-label={c("delete")}>✕</button>
                  </div>
                ))}
                {(open.risks ?? []).length === 0 && <p className="text-xs text-dim">{t("noRisks")}</p>}
              </div>
              <form onSubmit={(e) => addRisk(open, e)} className="flex gap-2 mt-2">
                <input className="input !py-1 text-sm flex-1" placeholder={t("addRisk")} value={riskTitle} onChange={(e) => setRiskTitle(e.target.value)} />
                <select className="input !py-1 text-sm" value={riskLevel} onChange={(e) => setRiskLevel(e.target.value)}>
                  {RISK_LEVELS.map((l) => <option key={l} value={l}>{t(`risk.${l}`)}</option>)}
                </select>
                <button className="text-violet-400 text-sm hover:underline">{t("addBtn")}</button>
              </form>
            </section>
          </div>
        </>
      )}
    </main>
  );
}
