import React, { useEffect } from "react";
import { useRouter } from "expo-router";
import { useAuth } from "@/lib/auth";
import { Loading } from "@/components/ui";

export default function Index() {
  const { session, ready } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!ready) return;
    router.replace(session ? "/(tabs)" : "/(auth)/login");
  }, [ready, session, router]);

  return <Loading />;
}
