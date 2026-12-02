"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Memory = {
  id: string;
  kind: "profile" | "goals" | "projects" | "tasks" | "conversation" | "knowledge";
  key: string | null;
  content: string;
  updated_at: string;
};

const KINDS = ["profile", "goals", "projects", "tasks", "conversation", "knowledge"] as const;

export default function MemoryPage() {
  const c = useTranslations("common");
  const t = useTranslations("memory");
  const locale = useLocale();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const supabase = createClient();
    const [{ data: mems }, { data: settings }] = await Promise.all([
      supabase.from("memories").select("id,kind,key,content,updated_at")
        .eq("status", "active").order("updated_at", { ascending: false }).limit(100),
      supabase.from("user_settings").select("memory_enabled").eq("user_id",
        (await supabase.auth.getUser()).data.user!.id).maybeSingle(),
    ]);
    setMemories(mems ?? []);
    setEnabled(settings?.memory_enabled ?? true);
  }

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace(`/${locale}/login/`); return; }
      await load();
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, router]);

  async function toggleEnabled() {
    const supabase = createClient();
    const next = !enabled;
    setEnabled(next);
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from("user_settings").upsert({ user_id: user!.id, memory_enabled: next, updated_at: new Date().toISOString() });
    setNotice(next ? t("memoryOn") : t("memoryOff"));
  }

  async function saveEdit(id: string) {
    const content = editText.trim();
    if (!content) return;
    const supabase = createClient();
    await supabase.from("memories").update({ content, updated_at: new Date().toISOString() }).eq("id", id);
    setEditId(null);
    await load();
  }

  async function remove(id: string) {
    const supabase = createClient();
    await supabase.from("memories").delete().eq("id", id);
    await load();
  }

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  return (
    <main className="min-h-screen p-4 sm:p-6 max-w-3xl mx-auto">
      <header className="flex items-center justify-between mb-6">
        <Link href={`/${locale}/dashboard/`} className="text-2xl font-bold brand-gradient">MINDOS</Link>
        <Link href={`/${locale}/dashboard/`} className="text-sm text-dim hover:underline">{c("back")}</Link>
      </header>

      <div className="card mb-6 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">{t("title")}</h2>
          <p className="text-dim text-sm">{t("subtitle")}</p>
        </div>
        <button onClick={toggleEnabled} className={`px-4 py-2 rounded-lg text-sm font-medium ${enabled ? "bg-violet-600" : "bg-white/10"}`}>
          {enabled ? t("on") : t("off")}
        </button>
      </div>
      {notice && <p className="text-dim text-sm mb-4">{notice}</p>}

      {memories.length === 0 ? (
        <p className="text-dim text-sm">{t("empty")}</p>
      ) : (
        KINDS.map((kind) => {
          const items = memories.filter((m) => m.kind === kind);
          if (!items.length) return null;
          return (
            <section key={kind} className="mb-6">
              <h3 className="font-semibold mb-2 text-sm uppercase tracking-wide text-dim">{t(`kind_${kind}`)}</h3>
              <div className="flex flex-col gap-2">
                {items.map((m) => (
                  <div key={m.id} className="card !p-3 flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      {m.key && <span className="text-xs text-dim block mb-1">{m.key}</span>}
                      {editId === m.id ? (
                        <textarea
                          className="input w-full text-sm"
                          rows={2}
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                        />
                      ) : (
                        <p className="text-sm whitespace-pre-wrap">{m.content}</p>
                      )}
                    </div>
                    <div className="flex gap-2 shrink-0 text-sm">
                      {editId === m.id ? (
                        <button onClick={() => saveEdit(m.id)} className="text-violet-400 hover:underline">{c("save")}</button>
                      ) : (
                        <button onClick={() => { setEditId(m.id); setEditText(m.content); }} className="text-dim hover:underline">{c("edit")}</button>
                      )}
                      <button onClick={() => remove(m.id)} className="text-dim hover:text-red-400">✕</button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })
      )}
    </main>
  );
}
