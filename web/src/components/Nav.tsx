"use client";

import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ThemeDots } from "@/components/ThemeSwitcher";

const ICONS: Record<string, string> = {
  dashboard: "◧",
  tasks: "✓",
  goals: "◎",
  calendar: "▤",
  projects: "◈",
  assistant: "✧",
  memory: "❖",
  analytics: "◔",
  notifications: "◔",
};

export default function Nav({ current }: { current?: string }) {
  const nav = useTranslations("nav");
  const c = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);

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
    <header className="app-header">
      <Link href={`/${locale}/dashboard/`} className="app-brand" aria-label="MINDOS">MINDOS</Link>

      <button className="app-burger" onClick={() => setOpen(true)} aria-label="menu">☰</button>

      <nav className="app-nav" aria-label="MINDOS">
        {items.map((it) => {
          const active = current === it.key;
          return (
            <Link key={it.key} href={it.href} className={`app-link${active ? " is-active" : ""}`}>
              <span aria-hidden className="app-link-icon">{ICONS[it.key]}</span>
              <span>{nav(it.key)}</span>
            </Link>
          );
        })}
      </nav>

      <div className="app-tools">
        <span className="theme-dots"><ThemeDots /></span>
        <button onClick={logout} className="app-logout">{c("logout")}</button>
      </div>

      {open && (
        <div className="app-sheet" role="dialog" aria-modal="true">
          <div className="flex items-center justify-between mb-2">
            <span className="app-brand">MINDOS</span>
            <button onClick={() => setOpen(false)} className="app-burger" aria-label="close">✕</button>
          </div>
          {items.map((it) => (
            <Link key={it.key} href={it.href} className={`app-link${current === it.key ? " is-active" : ""}`} onClick={() => setOpen(false)}>
              <span aria-hidden className="app-link-icon">{ICONS[it.key]}</span>
              <span>{nav(it.key)}</span>
            </Link>
          ))}
          <div className="mt-3 flex items-center justify-between">
            <ThemeDots />
            <button onClick={logout} className="app-logout">{c("logout")}</button>
          </div>
        </div>
      )}
    </header>
  );
}
