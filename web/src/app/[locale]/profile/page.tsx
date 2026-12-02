"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function ProfilePage() {
  const c = useTranslations("common");
  const p = useTranslations("profile");
  const locale = useLocale();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [timezone, setTimezone] = useState("Africa/Cairo");
  const [language, setLanguage] = useState(locale);
  const [saved, setSaved] = useState(false);
  const [ready, setReady] = useState(false);
  const [uid, setUid] = useState("");
  const [memOn, setMemOn] = useState(true);
  const [actionsOn, setActionsOn] = useState(true);
  const [speakOn, setSpeakOn] = useState(true);
  const [settingsSaved, setSettingsSaved] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace(`/${locale}/login/`); return; }
      setUid(user.id);
      setEmail(user.email ?? "");
      const { data: p } = await supabase.from("profiles").select("display_name,timezone,language").eq("id", user.id).single();
      if (p) {
        setName(p.display_name ?? "");
        setTimezone(p.timezone ?? "Africa/Cairo");
        setLanguage(p.language ?? locale);
      }
      const { data: st } = await supabase.from("user_settings").select("memory_enabled,ai_actions_enabled,voice_settings").eq("user_id", user.id).maybeSingle();
      if (st) {
        setMemOn(st.memory_enabled ?? true);
        setActionsOn(st.ai_actions_enabled ?? true);
        const vs = (st.voice_settings ?? {}) as { speak?: boolean };
        if (typeof vs.speak === "boolean") setSpeakOn(vs.speak);
      }
      setReady(true);
    })();
  }, [locale, router]);

  async function save() {
    const supabase = createClient();
    await supabase.from("profiles").update({ display_name: name, timezone, language }).eq("id", uid);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  function toggleTheme() {
    document.documentElement.classList.toggle("light");
  }

  async function saveSettings() {
    const supabase = createClient();
    const { data: st } = await supabase.from("user_settings").select("voice_settings").eq("user_id", uid).maybeSingle();
    const vs = { ...((st?.voice_settings ?? {}) as object), speak: speakOn };
    await supabase.from("user_settings").upsert({
      user_id: uid,
      memory_enabled: memOn,
      ai_actions_enabled: actionsOn,
      voice_settings: vs,
      updated_at: new Date().toISOString(),
    });
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 2000);
  }

  function Toggle({ on, set, label, hint }: { on: boolean; set: (v: boolean) => void; label: string; hint: string }) {
    return (
      <div className="flex items-center justify-between gap-4 py-2">
        <div>
          <p className="text-sm font-medium">{label}</p>
          <p className="text-xs text-dim">{hint}</p>
        </div>
        <button
          type="button"
          onClick={() => set(!on)}
          className={`w-11 h-6 rounded-full relative transition-colors ${on ? "bg-violet-600" : "bg-white/15"}`}
        >
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${on ? "end-5.5" : "end-0.5"}`} style={{ insetInlineStart: on ? "calc(100% - 22px)" : "2px" }} />
        </button>
      </div>
    );
  }

  if (!ready) return <main className="min-h-screen flex items-center justify-center text-dim">{c("loading")}</main>;

  return (
    <main className="min-h-screen p-6 max-w-2xl mx-auto">
      <header className="flex items-center justify-between mb-8">
        <Link href={`/${locale}/dashboard/`} className="text-2xl font-bold brand-gradient">MINDOS</Link>
        <Link href={`/${locale}/dashboard/`} className="text-sm text-dim hover:underline">{c("back")}</Link>
      </header>

      <div className="card flex flex-col gap-4">
        <h2 className="text-xl font-semibold">{name || email}</h2>
        <p className="text-dim text-sm">{email}</p>

        <label className="text-sm text-dim">Name / الاسم</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />

        <label className="text-sm text-dim">Timezone / المنطقة الزمنية</label>
        <input className="input" value={timezone} onChange={(e) => setTimezone(e.target.value)} />

        <label className="text-sm text-dim">Language / اللغة</label>
        <select className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="ar">العربية</option>
          <option value="en">English</option>
        </select>

        <div className="flex gap-3 mt-2">
          <button className="btn-primary" onClick={save}>{saved ? "✓" : c("save")}</button>
          <button className="btn-ghost" onClick={toggleTheme}>🌓</button>
          <Link className="btn-ghost" href={locale === "ar" ? "/en/profile/" : "/ar/profile/"}>{c("language")}</Link>
        </div>
      </div>

      <div className="card flex flex-col gap-1 mt-6">
        <h3 className="text-lg font-semibold mb-2">{p("settings")}</h3>
        <Toggle on={memOn} set={setMemOn} label={p("memoryEnabled")} hint={p("memoryHint")} />
        <Toggle on={actionsOn} set={setActionsOn} label={p("actionsEnabled")} hint={p("actionsHint")} />
        <Toggle on={speakOn} set={setSpeakOn} label={p("voiceSpeak")} hint={p("voiceSpeakHint")} />
        <button className="btn-primary mt-3 self-start" onClick={saveSettings}>{settingsSaved ? "✓" : c("save")}</button>
      </div>
    </main>
  );
}
