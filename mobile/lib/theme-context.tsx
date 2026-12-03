import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DEFAULT_MODE, DEFAULT_PALETTE, Mode, Tokens, tokensFor } from "./theme";
import { supabase } from "./supabase";

const KEY = "mindos.theme";

type Ctx = {
  palette: string;
  mode: Mode;
  tokens: Tokens;
  setPalette: (id: string) => void;
  setMode: (m: Mode) => void;
};
const ThemeCtx = createContext<Ctx | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ palette: string; mode: Mode }>({
    palette: DEFAULT_PALETTE,
    mode: DEFAULT_MODE,
  });
  const [hydrated, setHydrated] = useState(false);

  // Load the saved choice: account first, device second. Nothing is written
  // back until this finishes, so the default can never overwrite it.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next: { palette: string; mode: Mode } = { palette: DEFAULT_PALETTE, mode: DEFAULT_MODE };
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved?.palette) next = { palette: saved.palette, mode: saved.mode === "light" ? "light" : "dark" };
        }
      } catch {}
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data } = await supabase.from("profiles").select("theme_palette, theme_mode").eq("id", user.id).maybeSingle();
          if (data?.theme_palette) next = { palette: data.theme_palette, mode: data.theme_mode === "light" ? "light" : "dark" };
        }
      } catch {}
      if (cancelled) return;
      setState(next);
      setHydrated(true);
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
    if (!hydrated) return;
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        await supabase.from("profiles").update({ theme_palette: state.palette, theme_mode: state.mode }).eq("id", user.id);
      } catch {}
    })();
  }, [state, hydrated]);

  const setPalette = useCallback((id: string) => setState((s) => ({ ...s, palette: id })), []);
  const setMode = useCallback((m: Mode) => setState((s) => ({ ...s, mode: m })), []);
  const tokens = useMemo(() => tokensFor(state.palette, state.mode), [state]);
  const value = useMemo(
    () => ({ palette: state.palette, mode: state.mode, tokens, setPalette, setMode }),
    [state, tokens, setPalette, setMode],
  );

  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useTheme(): Ctx {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error("useTheme outside ThemeProvider");
  return ctx;
}
