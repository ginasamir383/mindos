"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Task = {
  id: string;
  title: string;
  status: "todo" | "in_progress" | "done" | "deferred" | "cancelled";
  priority: string;
  due_at: string | null;
};

export default function TasksPage() {
  const c = useTranslations("common");
  const t = useTranslations("dashboard");
  const locale = useLocale();
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);

  async function load() {
    const supabase = createClient();
    const { data } = await supabase
      .from("tasks")
      .select("id,title,status,priority,due_at")
      .neq("status", "cancelled")
      .order("due_at", { nullsFirst: false });
    setTasks(data ?? []);
  }

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace(`/${locale}/login/`); return; }
      await load();
      setReady(true);
    })();
  }, [locale, router]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from("tasks").insert({
      user_id: user!.id,
      title: title.trim(),
      due_at: due ? new Date(due).toISOString() : null,
      source: "manual",
    });
    setTitle("");
    setDue("");
    await load();
    setSaving(false);
  }

  async function toggle(task: Task) {
    const supabase = createClient();
    const done = task.status !== "done";
    await supabase.from("tasks").update({
      status: done ? "done" : "todo",
      completed_at: done ? new Date().toISOString() : null,
    }).eq("id", task.id);
    await load();
  }

  async function remove(id: string) {
    const supabase = createClient();
    await supabase.from("tasks").update({ status: "cancelled" }).eq("id", id);
    await load();
  }

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  return (
    <main className="min-h-screen p-6 max-w-3xl mx-auto">
      <header className="flex items-center justify-between mb-8">
        <Link href={`/${locale}/dashboard/`} className="text-2xl font-bold brand-gradient">MINDOS</Link>
        <Link href={`/${locale}/dashboard/`} className="text-sm text-dim hover:underline">{c("back")}</Link>
      </header>

      <form onSubmit={add} className="card flex flex-col sm:flex-row gap-3 mb-6">
        <input className="input flex-1" placeholder={t("newTask")} value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="input sm:w-48" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
        <button className="btn-primary" disabled={saving}>+</button>
      </form>

      <div className="flex flex-col gap-2">
        {tasks.length === 0 && <p className="text-dim">{t("emptyTasks")}</p>}
        {tasks.map((x) => (
          <div key={x.id} className="card flex items-center gap-3 !p-3">
            <input type="checkbox" checked={x.status === "done"} onChange={() => toggle(x)} className="w-5 h-5 accent-violet-500" />
            <span className={`flex-1 ${x.status === "done" ? "line-through text-dim" : ""}`}>{x.title}</span>
            {x.due_at && <span className="text-dim text-sm">{new Date(x.due_at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}</span>}
            <button onClick={() => remove(x.id)} className="text-dim hover:text-red-400">✕</button>
          </div>
        ))}
      </div>
    </main>
  );
}
