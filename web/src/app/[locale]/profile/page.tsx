"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function ProfilePage() {
  const c = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [timezone, setTimezone] = useState("Africa/Cairo");
  const [language, setLanguage] = useState(locale);
  const [saved, setSaved] = useState(false);
  const [ready, setReady] = useState(false);
  const [uid, setUid] = useState("");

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
    </main>
  );
}
