import React, { useEffect } from "react";
import { Tabs, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme-context";
import { Loading } from "@/components/ui";

function TabIcon({ name, color }: { name: keyof typeof Ionicons.glyphMap; color: unknown }) {
  return <Ionicons name={name} size={22} color={color as string} />;
}

export default function TabsLayout() {
  const { tokens } = useTheme();
  const { session, ready } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (ready && !session) router.replace("/(auth)/login");
  }, [ready, session, router]);

  if (ready && !session) return <Loading />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: tokens.bgSoft, borderTopColor: tokens.cardBorder, paddingTop: 6, height: 62 },
        tabBarActiveTintColor: tokens.primary,
        tabBarInactiveTintColor: tokens.textDim,
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "الرئيسية", tabBarIcon: ({ color }) => <TabIcon name="home-outline" color={color} /> }} />
      <Tabs.Screen name="tasks" options={{ title: "المهام", tabBarIcon: ({ color }) => <TabIcon name="checkmark-circle-outline" color={color} /> }} />
      <Tabs.Screen name="chat" options={{ title: "المساعد", tabBarIcon: ({ color }) => <TabIcon name="sparkles-outline" color={color} /> }} />
      <Tabs.Screen name="notifications" options={{ title: "التنبيهات", tabBarIcon: ({ color }) => <TabIcon name="notifications-outline" color={color} /> }} />
      <Tabs.Screen name="profile" options={{ title: "الملف", tabBarIcon: ({ color }) => <TabIcon name="person-outline" color={color} /> }} />
    </Tabs>
  );
}
