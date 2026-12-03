"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Nav from "@/components/Nav";

type Stats = {
  users: number;
  tasks: number;
  active_subs: number;
  by_plan: Record<string, number>;
  ai_messages_today: number;
  voice_seconds_today: number;
  actions_total: number;
  actions_failed: number;
  pending_suggestions: number;
  notifications_24h: number;
  for_date: string;
};

type UserRow = {
  id: string;
  email: string;
  display_name: string;
  language: string;
  timezone: string;
  created_at: string;
  last_sign_in_at: string | null;
  plan_id: string;
  ai_messages_today: number;
  voice_seconds_today: number;
  role: string | null;
};

type ProviderSettings = {
  provider: string;
  model: string;
  providers: string[];
  models: string[];
  key_configured: boolean;
};

type Plan = { id: string; name: string; price_cents: number; currency: string; interval: string; features: Record<string, unknown>; limits: Record<string, unknown> };

const TEXT = {
  ar: {
    title: "لوحة الإدارة",
    subtitle: "أرقام حقيقية من قاعدة البيانات، مفيش بيانات تجريبية.",
    forbidden: "الصفحة دي للمشرفين بس.",
    loading: "جاري التحميل...",
    users: "مستخدمين",
    tasks: "مهام",
    activeSubs: "اشتراكات نشطة",
    aiToday: "رسائل AI النهاردة",
    voiceToday: "ثواني صوت النهاردة",
    actions: "إجراءات AI",
    actionsFailed: "منها فاشلة",
    suggestions: "اقتراحات معلقة",
    notif24: "تنبيهات آخر ٢٤ ساعة",
    userList: "المستخدمون",
    plans: "الخطط والأسعار",
    price: "السعر (سنت)",
    save: "حفظ",
    saved: "اتحفظ",
    plan: "الخطة",
    aiTitle: "مزوّد الذكاء الاصطناعي",
    aiHint: "الموديل اللي المساعد بيرد بيه. التغيير بيسري على طول من غير نشر جديد.",
    aiProvider: "المزوّد",
    aiModel: "الموديل",
    aiKeyOk: "مفتاح المزوّد متسجّل على السيرفر.",
    aiKeyMissing: "مفتاح المزوّد مش متسجّل على السيرفر، فالمحادثة هتوقف لحد ما يتسجّل.",
    email: "البريد",
    name: "الاسم",
    joined: "تاريخ التسجيل",
    lastSeen: "آخر دخول",
    usage: "استخدام النهاردة",
    role: "الدور",
    admin: "مشرف",
    error: "حصل خطأ. جرّبي تاني.",
    day: "يوم",
  },
  en: {
    title: "Admin",
    subtitle: "Real numbers straight from the database. No sample data.",
    forbidden: "This page is for admins only.",
    loading: "Loading...",
    users: "Users",
    tasks: "Tasks",
    activeSubs: "Active subscriptions",
    aiToday: "AI messages today",
    voiceToday: "Voice seconds today",
    actions: "AI actions",
    actionsFailed: "failed",
    suggestions: "Pending suggestions",
    notif24: "Notifications (24h)",
    userList: "Users",
    plans: "Plans and prices",
    price: "Price (cents)",
    save: "Save",
    saved: "Saved",
    plan: "Plan",
    aiTitle: "AI provider",
    aiHint: "The model the assistant answers with. Changes take effect immediately, no redeploy.",
    aiProvider: "Provider",
    aiModel: "Model",
    aiKeyOk: "The provider key is configured on the server.",
    aiKeyMissing: "The provider key is not configured on the server, so chat will fail until it is.",
    email: "Email",
    name: "Name",
    joined: "Joined",
    lastSeen: "Last sign-in",
    usage: "Today's usage",
    role: "Role",
    admin: "admin",
    error: "Something went wrong. Try again.",
    day: "day",
  },
};

export default function AdminPage() {
  const locale = useLocale() === "en" ? "en" : "ar";
  const t = TEXT[locale];
  const router = useRouter();
  const [state, setState] = useState<"loading" | "forbidden" | "ready" | "error">("loading");
  const [stats, setStats] = useState<Stats | null>(null);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [savedId, setSavedId] = useState<string>("");
  const [ai, setAi] = useState<ProviderSettings | null>(null);
  const [aiModel, setAiModel] = useState<string>("");
  const [aiProvider, setAiProvider] = useState<string>("groq");
  const [aiSaved, setAiSaved] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string>("");

  const call = useCallback(async (body: Record<string, unknown>) => {
    const supabase = createClient();
    const { data, error } = await supabase.functions.invoke("admin-api", { body });
    if (error) throw error;
    return data as Record<string, unknown>;
  }, []);

  const load = useCallback(async () => {
    try {
      const s = await call({ action: "stats" });
      setStats(s.stats as Stats);
      const u = await call({ action: "users" });
      setUsers((u.users ?? []) as UserRow[]);
      const p = await call({ action: "plans" });
      const pr = await call({ action: "provider" });
      const list = (p.plans ?? []) as Plan[];
      setPlans(list);
      setPrices(Object.fromEntries(list.map((x) => [x.id, String(x.price_cents)])));
      if (pr && !pr.error) {
        const cfg = pr as ProviderSettings;
        setAi(cfg);
        setAiProvider(cfg.provider);
        setAiModel(cfg.model);
      }
      setState("ready");
    } catch {
      setState("error");
    }
  }, [call]);

  useEffect(() => {
    const supabase = createClient();
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { router.replace(`/${locale}/login/`); return; }
      try {
        await call({ action: "whoami" });
        sessionStorage.setItem("mindos.admin", "1");
      } catch {
        setState("forbidden");
        return;
      }
      await load();
    })();
  }, [call, load, locale, router]);

  async function savePrice(plan: Plan) {
    const cents = Number(prices[plan.id]);
    if (!Number.isFinite(cents)) return;
    try {
      await call({ action: "update_plan", id: plan.id, price_cents: cents });
      setSavedId(plan.id);
      setTimeout(() => setSavedId(""), 1800);
      await load();
    } catch {
      setState("error");
    }
  }

  async function saveAi() {
    setAiError("");
    try {
      const res = await call({ action: "update_provider", provider: aiProvider, model: aiModel });
      if (res && res.error) {
        setAiError(String(res.error));
        return;
      }
      setAi((prev) => (prev ? { ...prev, provider: aiProvider, model: aiModel } : prev));
      setAiSaved(true);
      setTimeout(() => setAiSaved(false), 2000);
    } catch {
      setAiError(t.error);
    }
  }

  async function changePlan(user: UserRow, planId: string) {
    try {
      await call({ action: "set_plan", user_id: user.id, plan_id: planId });
      await load();
    } catch {
      setState("error");
    }
  }

  if (state === "loading") return <main className="min-h-screen flex items-center justify-center text-dim">{t.loading}</main>;
  if (state === "forbidden") return <main className="min-h-screen flex items-center justify-center text-dim">{t.forbidden}</main>;
  if (state === "error" || !stats) return <main className="min-h-screen flex items-center justify-center text-dim">{t.error}</main>;

  const cards: { label: string; value: string; hint?: string }[] = [
    { label: t.users, value: String(stats.users) },
    { label: t.activeSubs, value: String(stats.active_subs) },
    { label: t.aiToday, value: String(stats.ai_messages_today) },
    { label: t.voiceToday, value: String(stats.voice_seconds_today) },
    { label: t.tasks, value: String(stats.tasks) },
    { label: t.actions, value: String(stats.actions_total), hint: `${stats.actions_failed} ${t.actionsFailed}` },
    { label: t.suggestions, value: String(stats.pending_suggestions) },
    { label: t.notif24, value: String(stats.notifications_24h) },
  ];

  return (
    <main className="min-h-screen p-6 max-w-6xl mx-auto">
      <Nav current="admin" />

      <div className="mb-6">
        <h2 className="text-3xl font-semibold mb-1">{t.title}</h2>
        <p className="text-dim">{t.subtitle}</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        {cards.map((c) => (
          <div key={c.label} className="card">
            <p className="text-dim text-sm mb-1">{c.label}</p>
            <p className="text-2xl font-semibold">{c.value}</p>
            {c.hint && <p className="text-dim text-xs mt-1">{c.hint}</p>}
          </div>
        ))}
      </div>

      <div className="card mb-8">
        <h3 className="text-xl font-semibold mb-1">{t.aiTitle}</h3>
        <p className="text-dim text-sm mb-4">{t.aiHint}</p>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="text-dim text-xs block mb-1">{t.aiProvider}</label>
            <select className="input" value={aiProvider} onChange={(e) => setAiProvider(e.target.value)}>
              {(ai?.providers ?? ["groq"]).map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-dim text-xs block mb-1">{t.aiModel}</label>
            <select className="input" value={aiModel} onChange={(e) => setAiModel(e.target.value)}>
              {(ai?.models ?? []).map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-dim text-xs mt-3">
          {ai?.key_configured ? t.aiKeyOk : t.aiKeyMissing}
        </p>
        {aiError && <p className="text-sm mt-2" style={{ color: "var(--danger, #b91c1c)" }}>{aiError}</p>}
        <button className="btn-primary text-sm mt-3" onClick={saveAi}>
          {aiSaved ? t.saved : t.save}
        </button>
      </div>

      <div className="card mb-8">
        <h3 className="text-xl font-semibold mb-4">{t.plans}</h3>
        <div className="grid gap-3 md:grid-cols-3">
          {plans.map((p) => (
            <div key={p.id} className="rounded-xl border p-4" style={{ borderColor: "var(--border)" }}>
              <p className="font-semibold mb-2">{p.name}</p>
              <label className="text-dim text-xs block mb-1">{t.price}</label>
              <input
                className="input mb-2"
                inputMode="numeric"
                value={prices[p.id] ?? ""}
                onChange={(e) => setPrices((prev) => ({ ...prev, [p.id]: e.target.value.replace(/[^0-9]/g, "") }))}
              />
              <p className="text-dim text-xs mb-2">
                {p.currency} / {p.interval}
              </p>
              <button className="btn-primary text-sm w-full" onClick={() => savePrice(p)}>
                {savedId === p.id ? t.saved : t.save}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3 className="text-xl font-semibold mb-4">{t.userList}</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-dim">
                <th className="text-start p-2">{t.email}</th>
                <th className="text-start p-2">{t.name}</th>
                <th className="text-start p-2">{t.plan}</th>
                <th className="text-start p-2">{t.usage}</th>
                <th className="text-start p-2">{t.lastSeen}</th>
                <th className="text-start p-2">{t.role}</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-t" style={{ borderColor: "var(--border)" }}>
                  <td className="p-2">{u.email}</td>
                  <td className="p-2">{u.display_name || "-"}</td>
                  <td className="p-2">
                    <select className="input" value={u.plan_id} onChange={(e) => changePlan(u, e.target.value)}>
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="p-2">{u.ai_messages_today} AI · {u.voice_seconds_today}s</td>
                  <td className="p-2">{u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleDateString(locale === "ar" ? "ar-EG" : "en-US") : "-"}</td>
                  <td className="p-2">{u.role === "admin" ? t.admin : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
