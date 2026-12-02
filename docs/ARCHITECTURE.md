# MINDOS - Architecture & Technical Decisions

Product: MINDOS - AI Personal Life Operating System
Tagline: Your Life. Your Mind. Your AI.
Owner: Hagar Abdulmutalib
Spec: 24-section product brief (WhatsApp, 2026-12-02)
Doc version: 1.0 (Phase 1 output)

---

## 1. System overview

MINDOS is a real, full-stack product: a web app and Android/iOS apps backed by one
shared backend with real accounts, a real database, and a real AI model wired in
server-side. No mock AI, no fake data, no API keys in client code.

```
+------------------+        +-----------------------------+
|  Web app         |        |  Mobile app (Expo RN)       |
|  Next.js static  |        |  Android APK/AAB, iOS       |
+--------+---------+        +--------------+--------------+
         |                                 |
         |  HTTPS / Supabase JS client     |
         v                                 v
+---------------------------------------------------------+
|                     SUPABASE PROJECT                    |
|  Auth (email + Google OAuth)                            |
|  PostgreSQL + Row Level Security (per-user isolation)   |
|  Storage (avatars, attachments, project files)          |
|  Realtime (sync across devices)                         |
|  pg_cron (scheduled jobs)                               |
|  Edge Functions (Deno) = API Layer:                     |
|    - ai-chat        (assistant orchestration + tools)   |
|    - ai-voice       (STT/TTS proxy)                     |
|    - memory-extract (conversation -> smart memory)      |
|    - daily-briefing (cron)                              |
|    - suggestions-engine (cron, proactive suggestions)   |
|    - notifications-dispatch (cron)                      |
|    - calendar-sync (Google Calendar, opt-in)            |
|    - billing-webhook (subscription verification)        |
|    - admin-* (server-enforced admin API)                |
+---------------------+-----------------------------------+
                      |
                      v
        +-----------------------------+
        |  AI provider (server-side   |
        |  only, swappable):          |
        |  default: Groq (LLM +       |
        |  Whisper STT)               |
        |  alt: OpenAI / Gemini via   |
        |  admin config               |
        +-----------------------------+
```

## 2. Stack choices (with reasons)

| Layer | Choice | Why |
|---|---|---|
| Web frontend | Next.js (React, TypeScript), Tailwind CSS + shadcn/ui, next-intl (ar/en, full RTL/LTR) | Spec section 18 suggests Next.js; static export hosts free on GitHub Pages; all data loads client-side from Supabase so no Node server needed |
| Web hosting | GitHub Pages (owner's GitHub `ginasamir383`) | Already established and approved pattern from the Wird project; free. Vercel noted as fallback if SSR is ever needed |
| Backend / DB | Supabase (PostgreSQL, Auth, RLS, Storage, Realtime, Edge Functions, pg_cron) | Spec section 18 explicitly suggests Supabase; one platform covers DB, auth, API, files, jobs; free tier is enough to launch |
| Auth | Supabase Auth: email+password (verification, reset) + Google Sign-in | Covers every requirement in spec section 3; sessions/JWT handled by platform |
| AI layer | Provider-agnostic wrapper inside Edge Functions. Default provider: Groq (LLaMA 3.3 70B - real tool/function calling, strong Arabic, free tier). Whisper (Groq) for Arabic STT. TTS: provider voice or Web Speech API on client | Keeps keys server-side; provider swappable from admin settings without code change (spec 18: AI Service Layer) |
| Semantic memory | pgvector extension inside Supabase Postgres | Spec 18 asks for vector search "when needed"; no separate vector DB service to pay for |
| Mobile (Phase 7) | Expo (React Native), EAS Build for APK/AAB | Spec 18 allows Expo; one codebase for Android + iOS against the same backend |
| Push notifications | FCM (via Expo Push on mobile, web push on web) | FCM account already exists under owner's Google account (Wird project); a separate MINDOS Firebase project will be created at Phase 6/7 |
| Payments (Phase 8) | Stripe for web checkout; Google Play Billing / Apple IAP for mobile tiers; server-side verification via billing-webhook | Real payments only, per spec 17 |

## 3. Database design

Full DDL lives in `db/schema.sql`. Highlights:

- Every user table carries `user_id uuid references auth.users` and is protected by
  Row Level Security policies (`auth.uid() = user_id`). Each user's data space is
  fully isolated (spec 3, 20).
- **memories**: typed by the six memory kinds in spec 5 (profile, goals, projects,
  tasks, conversation, knowledge), with `embedding vector` for semantic recall,
  `consent` flag, `status` (active/superseded) so conflicting facts are resolved,
  not duplicated. Users can view/edit/delete/disable memory (spec 5).
- **tasks / goals / projects / events**: full entities with recurrence, subtasks
  (`parent_task_id`), goal milestones, project phases, decision log, risks,
  progress percentages, and `source` (manual / ai / voice) so analytics are real.
- **conversations / messages**: full assistant history; messages store tool-call
  records.
- **ai_actions**: audit log of every action the AI executes (tool name, input,
  output, approval status). Spec 20 requires an AI action log and a kill switch
  (`ai_actions_enabled` in user_settings).
- **suggestions**: proactive suggestions with pending/accepted/dismissed state -
  the system proposes and waits for approval (spec 14).
- **plans / subscriptions / usage_counters**: 3 tiers (FREE/PRO/ULTRA) with server
  -side limits enforced in the ai-chat function; subscription status verified
  server-side (spec 17).
- **admin_users**: separate role table; admin APIs check it server-side. Admin
  dashboard pages are never protected by UI hiding alone (spec 21).

## 4. API layer (Edge Functions)

| Function | Trigger | Job |
|---|---|---|
| ai-chat | POST from app | Loads profile+memory context, calls LLM with tool definitions (create_task, create_goal, update_event, split_project, search_memory, ...), validates inputs + permissions, executes approved tools, logs to ai_actions, enforces tier rate limits |
| ai-voice | POST | Audio -> STT (Whisper) -> ai-chat pipeline -> TTS audio reply; push-to-talk and continuous modes (spec 11) |
| memory-extract | after each conversation | Pulls durable facts into typed memories, dedupes/conflict-resolves, only with memory enabled + consent rules (spec 5) |
| daily-briefing | pg_cron (user's morning, per timezone) | Builds the AI Daily Briefing: today's load, priorities, conflicts, best task order (spec 6) |
| suggestions-engine | pg_cron hourly | Detects overload days, stalled goals, schedule conflicts, deadlines at risk -> creates `suggestions` rows (spec 14) |
| notifications-dispatch | pg_cron 5-min | Sends due reminders/briefings via web push / FCM, respecting per-user notification prefs (spec 12) |
| calendar-sync | on demand + cron | Two-way Google Calendar sync only after explicit user opt-in; never modifies external events without approval (spec 10) |
| billing-webhook | provider webhook | Verifies subscription events server-side and updates `subscriptions` (spec 17) |
| admin-api | POST | User counts, active users, AI consumption, errors, plan management, provider settings; admin role enforced server-side (spec 21) |

## 5. Security model (spec 20)

- RLS on every user table; service role key only in Edge Functions, never shipped.
- AI/LLM keys stored as Supabase function secrets (server-side env), never in
  frontend or app bundle.
- Rate limiting per user per tier inside ai-chat (usage_counters).
- Sensitive memory fields encrypted at rest via pgcrypto where the content is
  flagged sensitive; memory of sensitive data only with explicit consent.
- Audit: ai_actions log; auth events via Supabase Auth; no user data in logs.
- Account deletion: `delete-user` function wipes all user rows + storage files
  (CASCADE) on user request.

## 6. External services needed (flagged to owner via main agent)

| Service | Cost | Needed for | Status |
|---|---|---|---|
| Supabase project (free tier) | Free | Phase 2 onward (DB, auth, API) | New account under her ownership (sign-up via her GitHub `ginasamir383`). Needs her one-tap approval / any verification step |
| Groq API key for MINDOS | Free tier | Phase 3 (real AI) | A Groq account already exists (created for Wird). Proposed: create a dedicated MINDOS key inside that account. Needs her OK since the original key was approved for Wird's recitation feature. Alternative: she supplies an OpenAI/Gemini key - settings UI supports swapping providers |
| Firebase (MINDOS project) | Free tier | Phase 6/7 push notifications | Under her existing Google account |
| Stripe account | Free to create, per-transaction fees | Phase 8 subscriptions | Deferred; flagged again at Phase 8 |
| Apple Developer Program | $99/year (PAID) | Phase 7 iOS store publish | Deferred; Android APK works without it. Flagged again at Phase 7 |

## 7. Decision log

- D1 (2026-12-02): Supabase chosen over a hand-rolled Node/Postgres backend:
  spec suggests it, RLS gives per-user isolation by default, Edge Functions keep
  AI keys server-side, free tier launches the product without paid services.
- D2: Next.js static export on GitHub Pages instead of a hosted Node server: no
  server cost, proven publish flow with owner's GitHub; all dynamic behavior is
  data-driven via Supabase so SSR is unnecessary at launch.
- D3: Groq as default AI provider: existing owner-approved account, free tier,
  real tool calling + Arabic Whisper STT in one provider; wrapper keeps it
  swappable per spec.
- D4: pgvector inside Postgres instead of a separate vector DB: one less paid
  service, sufficient for per-user memory recall.
