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
  const [streaming, setStreaming] = useState("");
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  // Push-to-talk state
  const [recording, setRecording] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [speakOn, setSpeakOn] = useState(true);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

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
      const { data: st } = await supabase.from("user_settings").select("voice_settings").eq("user_id", user.id).maybeSingle();
      const vs = (st?.voice_settings ?? {}) as { speak?: boolean };
      if (typeof vs.speak === "boolean") setSpeakOn(vs.speak);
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

    const fail = (msg: string) => {
      setError(msg);
      setMessages((m) => m.filter((x) => x.id !== optimistic.id));
      setInput(text);
      setStreaming("");
      setSending(false);
    };

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ai-chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
          Authorization: `Bearer ${session?.access_token ?? ""}`,
        },
        body: JSON.stringify({ conversation_id: activeId, message: text, locale }),
      });
      if (!res.ok || !res.body) {
        let serverMsg = "";
        try { const b = await res.json(); if (b?.message) serverMsg = b.message; } catch { /* generic */ }
        fail(serverMsg || t("sendError"));
        return;
      }

      // SSE stream: {delta} lines, then one {done, conversation_id, reply}.
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let raw = "";
      let donePayload: { conversation_id: string; reply: string } | null = null;
      let streamErr = "";
      const visible = (full: string) => {
        const nl = full.lastIndexOf("\n");
        const head = nl >= 0 ? full.slice(0, nl) : "";
        const tail = nl >= 0 ? full.slice(nl + 1) : full;
        const headShown = head.split("\n").filter((l) => !l.trimStart().startsWith("ACTION:")).join("\n");
        const t = tail.trimStart();
        const tailShown = "ACTION:".startsWith(t) || t.startsWith("ACTION:") ? "" : tail;
        return (headShown + (headShown && tailShown ? "\n" : "") + tailShown).trimStart();
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line.startsWith("data:")) continue;
          try {
            const payload = JSON.parse(line.slice(5).trim());
            if (payload.delta) { raw += payload.delta; setStreaming(visible(raw)); }
            else if (payload.done) donePayload = payload;
            else if (payload.error) streamErr = payload.detail || payload.error;
          } catch { /* partial line */ }
        }
      }
      setStreaming("");
      if (streamErr || !donePayload) {
        fail(streamErr ? t("sendError") : t("sendError"));
        return;
      }
      setActiveId(donePayload.conversation_id);
      await loadMessages(donePayload.conversation_id);
      await loadConversations();
    } catch {
      fail(t("sendError"));
      return;
    }
    setSending(false);
  }

  function stopPlayback() {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    setAudioPlaying(false);
  }

  function playReply(b64: string) {
    stopPlayback();
    const a = new Audio(`data:audio/wav;base64,${b64}`);
    audioRef.current = a;
    setAudioPlaying(true);
    a.onended = () => setAudioPlaying(false);
    a.onerror = () => setAudioPlaying(false);
    a.play().catch(() => setAudioPlaying(false));
  }

  async function toggleSpeak() {
    const next = !speakOn;
    setSpeakOn(next);
    if (!next) stopPlayback();
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data: st } = await supabase.from("user_settings").select("voice_settings").eq("user_id", user.id).maybeSingle();
    const vs = { ...((st?.voice_settings ?? {}) as object), speak: next };
    await supabase.from("user_settings").upsert({ user_id: user.id, voice_settings: vs });
  }

  function pickMime(): string {
    const cands = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    if (typeof MediaRecorder === "undefined") return "";
    return cands.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
  }

  async function startRecording() {
    setError("");
    stopPlayback(); // barge-in: stop any playing reply
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mime = pickMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        void sendVoice(blob);
      };
      recorderRef.current = rec;
      rec.start(250);
      setRecording(true);
    } catch {
      setError(t("noMic"));
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    recorderRef.current = null;
    setRecording(false);
  }

  async function micClick() {
    if (voiceBusy) return;
    if (recording) stopRecording();
    else await startRecording();
  }

  function blobToB64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result).split(",")[1] ?? "");
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
  }

  async function sendVoice(blob: Blob) {
    if (blob.size < 1000) return; // too short, ignore
    setVoiceBusy(true);
    setError("");
    const supabase = createClient();
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const audio_base64 = await blobToB64(blob);
      const fmt = blob.type.includes("mp4") ? "mp4" : blob.type.includes("ogg") ? "ogg" : "webm";
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/ai-voice`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
          Authorization: `Bearer ${session?.access_token ?? ""}`,
        },
        body: JSON.stringify({ audio_base64, format: fmt, locale, conversation_id: activeId, speak: speakOn }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body) { setError(t("voiceError")); setVoiceBusy(false); return; }
      if (body.error === "no_speech") { setError(t("noSpeech")); setVoiceBusy(false); return; }
      if (body.error) { setError(t("voiceError")); setVoiceBusy(false); return; }
      const convId = body.conversation_id ?? activeId;
      if (convId) setActiveId(convId);
      if (convId) await loadMessages(convId); else if (body.transcript) {
        setMessages((m) => [...m,
          { id: `v-${Date.now()}`, role: "user", content: body.transcript, created_at: new Date().toISOString() },
          { id: `vr-${Date.now()}`, role: "assistant", content: body.reply ?? "", created_at: new Date().toISOString() },
        ]);
      }
      await loadConversations();
      if (speakOn && body.audio_base64) playReply(body.audio_base64);
    } catch {
      setError(t("voiceError"));
    }
    setVoiceBusy(false);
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
            {streaming && <div className="max-w-[85%] px-4 py-2 rounded-2xl whitespace-pre-wrap text-sm self-start bg-white/10">{streaming}</div>}
            {sending && !streaming && <div className="self-start text-dim text-sm px-4">{t("thinking")}</div>}
            <div ref={bottomRef} />
          </div>
          {error && <p className="text-red-400 text-sm mt-2">{error}</p>}
          {recording && <p className="text-red-400 text-sm mt-2 animate-pulse">● {t("recording")}</p>}
          {voiceBusy && <p className="text-dim text-sm mt-2">{t("voiceBusy")}</p>}
          <form onSubmit={send} className="flex gap-2 mt-3 items-center">
            <button
              type="button"
              onClick={toggleSpeak}
              title={t("voiceReplies")}
              className={`btn-ghost px-2 ${speakOn ? "" : "opacity-40"}`}
            >
              {speakOn ? "🔊" : "🔇"}
            </button>
            <input
              className="input flex-1"
              placeholder={t("placeholder")}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
            <button
              type="button"
              onClick={micClick}
              disabled={voiceBusy}
              title={t("mic")}
              className={`btn-ghost px-3 ${recording ? "bg-red-600/60 animate-pulse" : ""}`}
            >
              {recording ? "⏹" : "🎤"}
            </button>
            {audioPlaying && (
              <button type="button" onClick={stopPlayback} title={t("stopAudio")} className="btn-ghost px-2">⏸</button>
            )}
            <button className="btn-primary" disabled={sending || !input.trim()}>{t("send")}</button>
          </form>
        </section>
      </div>
    </main>
  );
}
