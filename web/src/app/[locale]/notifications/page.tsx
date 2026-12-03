"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Nav from "@/components/Nav";

const TYPE_KEYS = ["reminder", "overdue", "briefing", "suggestion", "system"];

type Notification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
};

export default function NotificationsPage() {
  const t = useTranslations("notifications");
  const c = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);

  async function load() {
    const supabase = createClient();
    const { data } = await supabase
      .from("notifications")
      .select("id,type,title,body,data,read_at,created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    setItems((data ?? []) as Notification[]);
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

  async function markRead(id: string) {
    const supabase = createClient();
    await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
    setItems((prev) => prev.map((x) => (x.id === id ? { ...x, read_at: new Date().toISOString() } : x)));
  }

  async function markAllRead() {
    const supabase = createClient();
    const now = new Date().toISOString();
    await supabase.from("notifications").update({ read_at: now }).is("read_at", null);
    setItems((prev) => prev.map((x) => ({ ...x, read_at: x.read_at ?? now })));
  }

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  const unread = items.filter((x) => !x.read_at).length;

  return (
    <main className="min-h-screen p-6 max-w-4xl mx-auto">
      <header className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <h1 className="text-2xl font-bold brand-gradient">MINDOS</h1>
        <Nav current="notifications" />
      </header>

      <div className="flex items-center justify-between mb-6 gap-4">
        <div>
          <h2 className="text-3xl font-semibold mb-1">{t("title")}</h2>
          <p className="text-dim">{t("subtitle", { n: String(unread) })}</p>
        </div>
        {unread > 0 && (
          <button onClick={markAllRead} className="btn-primary text-sm">{t("markAllRead")}</button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="card text-dim">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((x) => (
            <li key={x.id} className="card" style={x.read_at ? undefined : { borderColor: "var(--primary)" }}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs px-2 py-0.5 rounded-full bg-white/10 text-dim">
                      {TYPE_KEYS.includes(x.type) ? t(`types.${x.type}`) : x.type}
                    </span>
                    <span className="text-xs text-dim">
                      {new Date(x.created_at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
                    </span>
                  </div>
                  <p className="font-medium">{x.title}</p>
                  {x.body && <p className="text-dim text-sm mt-1">{x.body}</p>}
                </div>
                {!x.read_at && (
                  <button onClick={() => markRead(x.id)} className="text-xs text-dim hover:underline whitespace-nowrap">
                    {t("markRead")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
