"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Message = { id: string; role: "user" | "assistant"; content: string; created_at: string };
type Conversation = { id: string; title: string | null; updated_at: string };

export default function ChatPage() {
  const c = useTranslations("common");
  const t = useTranslations("chat");
  const locale = useLocale();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  async function loadConversations() {
    const supabase = createClient();
    const { data } = await supabase
      .from("conversations")
      .select("id,title,updated_at")
      .eq("archived", false)
      .order("updated_at", { ascending: false })
      .limit(30);
    setConversations(data ?? []);
  }

  async function loadMessages(convId: string) {
    const supabase = createClient();
    const { data } = await supabase
      .from("messages")
      .select("id,role,content,created_at")
      .eq("conversation_id", convId)
      .order("created_at", { ascending: true })
      .limit(100);
    setMessages((data ?? []).filter((m) => m.role === "user" || m.role === "assistant") as Message[]);
  }

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace(`/${locale}/login/`); return; }
      await loadConversations();
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, router]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  async function open(convId: string) {
    setActiveId(convId);
    setError("");
    await loadMessages(convId);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    const supabase = createClient();
    const optimistic: Message = { id: `tmp-${Date.now()}`, role: "user", content: text, created_at: new Date().toISOString() };
    setMessages((m) => [...m, optimistic]);
    setInput("");
    const { data, error: fnErr } = await supabase.functions.invoke("ai-chat", {
      body: { conversation_id: activeId, message: text, locale },
    });
    if (fnErr || !data?.reply) {
      setError(t("sendError"));
      setMessages((m) => m.filter((x) => x.id !== optimistic.id));
      setInput(text);
    } else {
      setActiveId(data.conversation_id);
      await loadMessages(data.conversation_id);
      await loadConversations();
    }
    setSending(false);
  }

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  return (
    <main className="min-h-screen p-4 sm:p-6 max-w-5xl mx-auto flex flex-col">
      <header className="flex items-center justify-between mb-4">
        <Link href={`/${locale}/dashboard/`} className="text-2xl font-bold brand-gradient">MINDOS</Link>
        <Link href={`/${locale}/dashboard/`} className="text-sm text-dim hover:underline">{c("back")}</Link>
      </header>

      <div className="flex gap-4 flex-1 min-h-0">
        <aside className="hidden sm:flex flex-col gap-2 w-56 shrink-0">
          <button onClick={() => { setActiveId(null); setMessages([]); setError(""); }} className="btn-primary text-sm">+ {t("newChat")}</button>
          <div className="flex flex-col gap-1 overflow-y-auto">
            {conversations.map((conv) => (
              <button
                key={conv.id}
                onClick={() => open(conv.id)}
                className={`text-start text-sm px-3 py-2 rounded-lg truncate ${conv.id === activeId ? "bg-violet-600/30" : "hover:bg-white/5"}`}
              >
                {conv.title || t("untitled")}
              </button>
            ))}
          </div>
        </aside>

        <section className="card flex-1 flex flex-col min-h-[70vh]">
          <div className="flex-1 overflow-y-auto flex flex-col gap-3 p-1">
            {messages.length === 0 && !sending && <p className="text-dim text-sm m-auto text-center px-6">{t("empty")}</p>}
            {messages.map((m) => (
              <div key={m.id} className={`max-w-[85%] px-4 py-2 rounded-2xl whitespace-pre-wrap text-sm ${m.role === "user" ? "self-end bg-violet-600/40" : "self-start bg-white/10"}`}>
                {m.content}
              </div>
            ))}
            {sending && <div className="self-start text-dim text-sm px-4">{t("thinking")}</div>}
            <div ref={bottomRef} />
          </div>
          {error && <p className="text-red-400 text-sm mt-2">{error}</p>}
          <form onSubmit={send} className="flex gap-2 mt-3">
            <input
              className="input flex-1"
              placeholder={t("placeholder")}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button className="btn-primary" disabled={sending || !input.trim()}>{t("send")}</button>
          </form>
        </section>
      </div>
    </main>
  );
}
