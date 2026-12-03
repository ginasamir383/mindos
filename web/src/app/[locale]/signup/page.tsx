"use client";

import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { ThemeDots } from "@/components/ThemeSwitcher";

export default function SignupPage() {
  const t = useTranslations("auth");
  const b = useTranslations("brand");
  const locale = useLocale();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function signUp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const supabase = createClient();
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: name } },
    });
    setBusy(false);
    if (error) setError(error.message);
    else setDone(true);
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6 relative">
      <div className="absolute top-4 end-4">
        <ThemeDots />
      </div>
      <div className="card w-full max-w-md">
        <h1 className="text-3xl font-bold brand-gradient">{b("name")}</h1>
        <p className="text-dim text-sm mt-1">{b("tagline")}</p>
        {done ? (
          <p className="mt-8">{t("checkEmail")}</p>
        ) : (
          <>
            <h2 className="text-xl font-semibold mt-8">{t("signupTitle")}</h2>
            <p className="text-dim text-sm mb-6">{t("signupSubtitle")}</p>
            <form onSubmit={signUp} className="flex flex-col gap-3">
              <input className="input" required placeholder={t("name")} value={name} onChange={(e) => setName(e.target.value)} />
              <input className="input" type="email" required placeholder={t("email")} value={email} onChange={(e) => setEmail(e.target.value)} />
              <input className="input" type="password" required minLength={8} placeholder={t("password")} value={password} onChange={(e) => setPassword(e.target.value)} />
              {error && <p className="text-red-400 text-sm">{error}</p>}
              <button className="btn-primary" disabled={busy}>{busy ? "..." : t("signup")}</button>
            </form>
            <div className="mt-4 text-sm">
              <Link className="text-dim hover:underline" href={`/${locale}/login/`}>{t("haveAccount")} {t("login")}</Link>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
