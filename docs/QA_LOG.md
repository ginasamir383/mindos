# MINDOS QA Log

Executed tests with real results, per `docs/QA_SPEC.md`. Every entry was run against the live deployment (https://ginasamir383.github.io/mindos/) and the live Supabase project, in a real browser and via direct API calls. No mocked results.

## Run 1 — 2026-12-02 (Phase 2: auth, dashboard, tasks, RLS, RTL, dark mode)

Environment: Chrome (cloud browser), desktop 1280x720 + mobile 390x844 emulation. API probes via curl with the publishable anon key and real user JWTs.

Test accounts:
- A: ginasamir383+mindos.test@gmail.com (email/password)
- B: ginasamir383+mindos.test2@gmail.com (email/password)
- Google: ginasamir383@gmail.com (Google OAuth)

### Results: 24 PASS / 1 FAIL found and fixed (re-tested PASS) / 5 minor notes

| # | Area | Test | Method | Result |
|---|------|------|--------|--------|
| 1 | Auth | Email signup (new alias B) | UI signup form | PASS — "check your email" shown, user created |
| 2 | Auth | Profile row auto-created on signup | SQL: profiles join auth.users | PASS — display_name "QA Tester Two" present |
| 3 | Auth | Email confirm + login | Dashboard confirm, UI login | PASS — dashboard greets by profile name |
| 4 | Auth | Wrong password | UI login with bad password | PASS — "Invalid login credentials" shown |
| 5 | Auth | Empty form submit | UI login, empty fields | PASS — native validation blocks, stays on page |
| 6 | Auth | Duplicate email signup | UI signup with existing email | PASS (expected behavior) — generic "check your email" (Supabase anti-enumeration), no duplicate user created |
| 7 | Auth | Google OAuth end-to-end | UI: chooser → consent → callback | PASS (verified earlier this session) |
| 8 | Auth | Logout → login again, data persists | UI | PASS |
| 9 | Tasks | Create task | UI | PASS — appears immediately |
| 10 | Tasks | Toggle done | UI + API read-back | PASS — status=done, completed_at set |
| 11 | Tasks | Delete (soft) | UI + API | PASS — status=cancelled, hidden from list |
| 12 | Tasks | Persistence after refresh | UI reload | PASS — task + done state intact |
| 13 | Tasks | Double-click submit | UI: 2 rapid clicks | FAIL → FIXED — duplicate rows created (no debounce). Fix: saving-state guard + disabled button; re-tested live after redeploy: 1 row created (PASS) |
| 14 | RLS | Anon key reads tasks | curl, publishable key only | PASS — HTTP 401 permission denied |
| 15 | RLS | A reads own / B reads tasks | curl with user JWTs | PASS — A sees own, B sees [] |
| 16 | RLS | B reads A's rows by explicit user_id filter | curl | PASS — [] |
| 17 | RLS | B updates A's task | curl PATCH | PASS — 0 rows affected |
| 18 | RLS | B deletes A's task | curl DELETE | PASS — 0 rows affected |
| 19 | RLS | B inserts task with A's user_id | curl POST | PASS — RLS violation error (42501) |
| 20 | RLS | B reads profiles | curl | PASS — sees only own profile |
| 21 | RLS | UI isolation: A logged in sees only A's tasks | UI | PASS — 0 of B's tasks visible |
| 22 | i18n | /ar/ pages RTL | Browser: dir=rtl, lang=ar, screenshots | PASS — login, dashboard, tasks fully RTL |
| 23 | Mobile | 390px viewport tasks page | Emulation + screenshot | PASS — layout usable, RTL correct |
| 24 | Theme | Dark/light toggle | UI + screenshots | PASS — both themes render correctly |
| 25 | Profile | Edit name + save + reload | UI | PASS — change persisted |

### Bug found and fixed
- **Missing table grants for the `authenticated` role**: RLS policies existed but `GRANT` statements were absent, so all client reads/writes failed with 42501. Fixed in DB and added grants to `db/schema.sql`. Found by API probe, not guessable from the UI alone.

### Minor notes (not blocking)
1. Task list has no edit UI (create/toggle/delete only). Edit planned for a later phase.
2. "Completion %" on the dashboard counts cancelled tasks in the denominator.
3. English greeting uses an Arabic comma ("Good evening،").
4. Datetime input shows mm/dd/yyyy on Arabic pages (browser locale).
5. Login error paragraph is not wired to `role="alert"` (a11y).

### Not tested yet (planned)
- Email-delivered confirmation link click-through (confirmation done via dashboard; Gmail not connected in agent scope).
- Password reset flow end-to-end (email delivery).
- Rate limiting / brute-force behavior.
- Features depending on unconfigured external APIs: AI chat (Groq Edge Function, Phase 3), push notifications (Firebase, Phase 6), payments (Stripe, Phase 8).
