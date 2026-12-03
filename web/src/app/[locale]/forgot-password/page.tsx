"use client";

import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { ThemeDots } from "@/components/ThemeSwitcher";

export default function ForgotPasswordPage() {
  const t = useTranslations("auth");
  const locale = useLocale();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function reset(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const supabase = createClient();
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/mindos/${locale}/login/`,
    });
    setBusy(false);
    setSent(true);
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6 relative">
      <div className="absolute top-4 end-4">
        <ThemeDots />
      </div>
      <div className="card w-full max-w-md">
        <h2 className="text-xl font-semibold">{t("resetTitle")}</h2>
        <p className="text-dim text-sm mb-6">{t("resetSubtitle")}</p>
        {sent ? (
          <p>{t("resetSent")}</p>
        ) : (
          <form onSubmit={reset} className="flex flex-col gap-3">
            <input className="input" type="email" required placeholder={t("email")} value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn-primary" disabled={busy}>{busy ? "..." : t("resetSend")}</button>
          </form>
        )}
        <div className="mt-4 text-sm">
          <Link className="text-dim hover:underline" href={`/${locale}/login/`}>{t("login")}</Link>
        </div>
      </div>
    </main>
  );
}
