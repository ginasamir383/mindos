# MINDOS mobile (Android-first)

Expo + React Native client for MINDOS. Same Supabase project, same functions and
the same six color palettes as the web app, so a palette picked on the web shows
up on the phone and the other way round (`profiles.theme_palette` / `theme_mode`).

## What it does today

- Email + password sign in / sign up against the live Supabase project.
- Home: Arabic greeting, today's date, open-task and completion counts, the
  morning briefing, today's tasks and pending suggestions.
- Tasks: list, add, complete / un-complete.
- Assistant: chat against the `ai-chat` edge function (`stream:false`), so the
  same memory, actions and confirmations the web app has.
- Notifications: list + mark read.
- Profile: palette picker (6 palettes), light/dark switch, notification
  preferences, sign out.

## Run locally

```
npm install
npx expo start        # then press "a" for an Android device/emulator
```

## Checks used before every commit

```
npx tsc --noEmit                       # strict typecheck, must be clean
npx expo export --platform android     # real Metro/Hermes bundle must build
npx expo export --platform web         # used for headless visual QA
```

The web export is only a QA surface: it lets the screens be rendered in headless
Chrome with a seeded session so the real UI can be inspected. The shipped app is
the Android bundle.
