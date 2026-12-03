import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { registerPushToken } from "./push";

type Ctx = { session: Session | null; ready: boolean; signOut: () => Promise<void> };
const AuthCtx = createContext<Ctx>({ session: null, ready: false, signOut: async () => {} });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Register this phone for push once a session exists (no-op on web/simulator).
  useEffect(() => {
    if (session?.user?.id) void registerPushToken(session.user.id);
  }, [session?.user?.id]);

  const value = useMemo(
    () => ({ session, ready, signOut: async () => { await supabase.auth.signOut(); } }),
    [session, ready],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  return useContext(AuthCtx);
}
