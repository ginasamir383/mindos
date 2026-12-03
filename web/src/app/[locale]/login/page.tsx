"use client";

import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ThemeDots } from "@/components/ThemeSwitcher";
import { GOOGLE_OAUTH_ENABLED } from "@/lib/features";

export default function LoginPage() {
  const t = useTranslations("auth");
  const b = useTranslations("brand");
  const locale = useLocale();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setBusy(false);
    } else {
      router.push(`/${locale}/dashboard/`);
    }
  }

  async function signInGoogle() {
    const supabase = createClient();
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH ?? "/mindos"}/${locale}/dashboard/` },
    });
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6 relative">
      <div className="absolute top-4 end-4">
        <ThemeDots />
      </div>
      <div className="card w-full max-w-md">
        <h1 className="text-3xl font-bold brand-gradient">{b("name")}</h1>
        <p className="text-dim text-sm mt-1">{b("tagline")}</p>
        <h2 className="text-xl font-semibold mt-8">{t("loginTitle")}</h2>
        <p className="text-dim text-sm mb-6">{t("loginSubtitle")}</p>
        <form onSubmit={signIn} className="flex flex-col gap-3">
          <input className="input" type="email" required placeholder={t("email")} value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="input" type="password" required placeholder={t("password")} value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <button className="btn-primary" disabled={busy}>{busy ? "..." : t("login")}</button>
        </form>
        {GOOGLE_OAUTH_ENABLED && <button onClick={signInGoogle} className="btn-ghost w-full mt-3">{t("google")}</button>}
        <div className="flex justify-between mt-4 text-sm">
          <Link className="text-dim hover:underline" href={`/${locale}/forgot-password/`}>{t("forgot")}</Link>
          <Link className="text-dim hover:underline" href={`/${locale}/signup/`}>{t("noAccount")} {t("signup")}</Link>
        </div>
      </div>
    </main>
  );
}
