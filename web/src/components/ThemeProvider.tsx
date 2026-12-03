"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DEFAULT_MODE, DEFAULT_PALETTE, Mode, STORAGE_KEY, applyTheme } from "@/lib/theme";
import { createClient } from "@/lib/supabase/client";

type ThemeState = {
  palette: string;
  mode: Mode;
  setPalette: (id: string) => void;
  setMode: (m: Mode) => void;
  toggleMode: () => void;
};

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<{ palette: string; mode: Mode }>({
    palette: DEFAULT_PALETTE,
    mode: DEFAULT_MODE,
  });
  // True once the saved choice (profile first, device second) has been applied.
  // Until then nothing is written back, so the default never overwrites it.
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next: { palette: string; mode: Mode } = { palette: DEFAULT_PALETTE, mode: DEFAULT_MODE };
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
        if (saved?.palette) {
          next = { palette: saved.palette, mode: saved.mode === "light" ? "light" : "dark" };
        }
      } catch { /* ignore malformed value */ }

      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data } = await supabase
            .from("profiles")
            .select("theme_palette, theme_mode")
            .eq("id", user.id)
            .maybeSingle();
          if (data?.theme_palette) {
            next = { palette: data.theme_palette, mode: data.theme_mode === "light" ? "light" : "dark" };
          }
        }
      } catch { /* offline or column missing: keep the device choice */ }

      if (cancelled) return;
      setTheme(next);
      setHydrated(true);
    })();
    return () => { cancelled = true; };
  }, []);

  // Paint on every change; remember it on the device; save it to the profile
  // only after hydration, so the default can never overwrite a saved palette.
  useEffect(() => {
    applyTheme(theme.palette, theme.mode);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
    } catch { /* storage may be unavailable */ }
    if (!hydrated) return;
    (async () => {
      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        await supabase
          .from("profiles")
          .update({ theme_palette: theme.palette, theme_mode: theme.mode })
          .eq("id", user.id);
      } catch { /* keep the local choice if the write fails */ }
    })();
  }, [theme, hydrated]);

  const setPalette = useCallback((id: string) => setTheme((t) => ({ ...t, palette: id })), []);
  const setMode = useCallback((m: Mode) => setTheme((t) => ({ ...t, mode: m })), []);
  const toggleMode = useCallback(
    () => setTheme((t) => ({ ...t, mode: t.mode === "dark" ? "light" : "dark" })),
    [],
  );

  const value = useMemo(
    () => ({ palette: theme.palette, mode: theme.mode, setPalette, setMode, toggleMode }),
    [theme.palette, theme.mode, setPalette, setMode, toggleMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeState {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
