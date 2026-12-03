"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DEFAULT_MODE, DEFAULT_PALETTE, Mode, STORAGE_KEY, applyTheme } from "@/lib/theme";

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

  // Load the saved choice once, then paint it.
  useEffect(() => {
    let saved: { palette?: string; mode?: Mode } | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    } catch { /* ignore malformed value */ }
    setTheme({
      palette: saved?.palette ?? DEFAULT_PALETTE,
      mode: saved?.mode === "light" ? "light" : "dark",
    });
  }, []);

  // Paint + remember on every change.
  useEffect(() => {
    applyTheme(theme.palette, theme.mode);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
    } catch { /* storage may be unavailable */ }
  }, [theme]);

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
