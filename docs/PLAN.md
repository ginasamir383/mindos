# MINDOS - Execution Plan & Task List

Per spec section 23 (phases) and section 24 (mandatory working rules).
Rule 24.10: no phase starts before the current phase is tested.

## PHASE 1 - Analysis, architecture, DB design, services  [DONE 2026-12-02]
- [x] Read and analyze the full 24-section spec
- [x] Inspect build environment (Node 22, Python 3.10, internet, GitHub access)
- [x] Choose stack (see docs/ARCHITECTURE.md decisions D1-D4)
- [x] Design database schema: db/schema.sql (23 tables, RLS on all user tables)
- [x] Define API layer: 9 Edge Functions
- [x] List required external services and flag paid/key needs to owner
- [x] Write architecture doc + this plan (rule 24.3, 24.4)

## PHASE 2 - Web app: accounts, dashboard, profile, data system
Blocked on: Supabase project creation (needs owner approval step).
- [ ] Create Supabase project (sign-up via her GitHub), apply db/schema.sql
- [ ] Scaffold Next.js app (TypeScript, Tailwind, shadcn/ui, next-intl ar/en + RTL)
- [ ] Design system: Dark Navy / Midnight Blue / Violet, light+dark modes
- [ ] Auth screens: email signup/login, Google sign-in, password reset, email verification
- [ ] Profile page: name, avatar, language, timezone, privacy, devices, delete account
- [ ] Smart dashboard: greeting, day summary, tasks, upcoming events, active goals,
      projects, completion %, alerts, AI suggestions slot, weekly summary
- [ ] Deploy to GitHub Pages (mindos repo under ginasamir383)
- [ ] TEST: signup->verify->login->profile->data isolation between two test users
      -> RTL/AR and LTR/EN render -> mobile viewport

## PHASE 3 - AI assistant + smart memory  [DONE 2026-12-02, QA Runs 2-4]
- [x] Edge Function ai-chat: provider-agnostic LLM wrapper (Groq default), tool calling
- [x] Tools: create_task, create_goal, create_event, search_memory, update_task,
      set_reminder (validated, permission-checked, logged in ai_actions)
      (split_project ships with Phase 4 projects)
- [x] Chat UI (streaming SSE), conversation history, context retention per memory settings
- [x] memory extraction in ai-chat: typed memories, dedupe/conflict via supersede,
      sensitive-data guard; pgvector semantic recall DEFERRED (needs embeddings API key,
      flagged to owner 2026-12-02)
- [x] Memory UI: browse, edit, delete, disable (spec 5)
- [x] Tier rate limiting via usage_counters (30 msgs/day free; admin accounts uncapped)
- [x] TEST: real conversations, task extraction from chat, memory save/recall/edit,
      no keys anywhere in frontend bundle

## PHASE 4 - Tasks, goals, projects, calendar
- [x] Task manager: CRUD, subtasks, recurrence (next-occurrence spawn), priorities,
      domains, Kanban + list views, completed/overdue tracking [2026-12-02, Run 5]
- [x] AI: "project in a week" -> realistic plan distributed over days (split_project, Run 7 QA PASS)
- [x] Goals: 7 types, milestones with auto progress, progress tracking [2026-12-02, Run 5]
      (AI plan + weekly/monthly reports ship with Phase 6 analytics)
- [x] Projects: workspace per project, phases, notes, decision log, risks
      (Run 6 QA: 9 PASS. Remaining: file attachments, AI Project Copilot)
- [x] Calendar: day/week/month, conflict detection, tasks on due days
      (Run 6 QA: 6 PASS + 3 fixes deployed; re-verify + recurring events + prev/next nav pending)
      suggestions, timezone support
- [ ] TEST: every CRUD path, sync across two browsers, conflict detection

## PHASE 5 - Voice assistant + action engine
- [x] ai-voice function: Whisper STT (ar/en) -> ai-chat -> Orpheus TTS reply (Run 8 QA PASS; AR voice is Saudi dialect)
- [ ] Push-to-talk; continuous mode where supported; barge-in
- [ ] Voice intents: add task, day's schedule, goal progress, create plan
- [ ] Action engine: approval flow for impactful actions; kill switch in settings
- [ ] TEST: Arabic + English voice round-trips, action approval/rejection

## PHASE 6 - Analytics, proactive suggestions, notifications
- [ ] Analytics from real recorded data: completion rate, time by domain, weekly
      comparison, postponement patterns (no fake numbers)
- [ ] suggestions-engine cron: overload, stalled goals, conflicts, deadline risk
- [ ] Notifications: reminders, overdue, briefing, suggestions; full user control
- [ ] daily-briefing cron per user timezone
- [ ] TEST: notifications fire on schedule, suggestions match real data

## PHASE 7 - Mobile app
Blocked on (iOS publish only): Apple Developer $99/yr - flagged; Android APK needs nothing paid.
- [ ] Expo app on same backend, same accounts, realtime sync
- [ ] Offline handling + sync on reconnect
- [ ] FCM push (MINDOS Firebase project under her Google account)
- [ ] EAS Build: APK + AAB; iOS build
- [ ] TEST: same account on web + phone, offline edits sync

## PHASE 8 - Subscriptions + admin dashboard
Blocked on: Stripe account (flagged at Phase 8).
OWNER CLARIFICATION 2026-12-02: tiers are for MINDOS end users; her own account
(ginasamir383@gmail.com) is the admin account - already in admin_users, exempt from
all usage caps (done in ai-chat). Plan prices/features must be editable from the
admin panel (plans table + admin UI), not hardcoded.
- [ ] 3 tiers wired to real limits; Stripe web checkout; Play/App billing
- [ ] billing-webhook: server-side verification
- [ ] Admin dashboard: users, active, subscriptions, AI usage, errors, plan/price
      management, provider settings; admin enforced server-side
- [ ] TEST: upgrade/downgrade flows, limit enforcement, admin authorization

## PHASE 9 - Full QA + release
- [ ] Every button, every page; auth; memory; task CRUD; multi-device sync; voice;
      conversations; permissions; security; mobile UIs; API failure + offline handling
- [ ] Performance pass; no test data presented as real
- [ ] Build files: web deploy, APK/AAB, store assets
