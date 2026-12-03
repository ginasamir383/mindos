"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function Nav({ current }: { current?: string }) {
  const nav = useTranslations("nav");
  const c = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();

  const items: { key: string; href: string }[] = [
    { key: "dashboard", href: `/${locale}/dashboard/` },
    { key: "tasks", href: `/${locale}/tasks/` },
    { key: "goals", href: `/${locale}/goals/` },
    { key: "calendar", href: `/${locale}/calendar/` },
    { key: "projects", href: `/${locale}/projects/` },
    { key: "assistant", href: `/${locale}/chat/` },
    { key: "memory", href: `/${locale}/memory/` },
    { key: "analytics", href: `/${locale}/analytics/` },
    { key: "notifications", href: `/${locale}/notifications/` },
  ];

  async function logout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace(`/${locale}/login/`);
  }

  return (
    <nav className="flex flex-wrap gap-4 text-sm text-dim items-center">
      {items.map((it) => (
        <Link
          key={it.key}
          href={it.href}
          className="hover:underline"
          style={current === it.key ? { color: "var(--primary)" } : undefined}
        >
          {nav(it.key)}
        </Link>
      ))}
      <button onClick={logout} className="hover:underline">{c("logout")}</button>
    </nav>
  );
}
