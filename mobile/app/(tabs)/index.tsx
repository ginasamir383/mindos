import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme-context";
import { Badge, Body, Card, H1, H2, Muted, Screen } from "@/components/ui";

type Task = { id: string; title: string; status: string; priority: string; due_at: string | null };
type Suggestion = { id: string; type: string; payload: Record<string, unknown> };
type Briefing = { for_date: string; content: { summary?: string; focus?: string[] } };

export default function Dashboard() {
  const { tokens } = useTheme();
  const [name, setName] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [donePct, setDonePct] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const hour = new Date().getHours();
  const greet = hour < 12 ? "صباح الخير" : "مساء الخير";
  const today = new Date().toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long" });

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const [{ data: profile }, { data: openTasks }, { data: all }, { data: sugg }, { data: brief }] = await Promise.all([
      supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
      supabase.from("tasks").select("id,title,status,priority,due_at").neq("status", "done").neq("status", "cancelled").order("due_at").limit(5),
      supabase.from("tasks").select("status"),
      supabase.from("suggestions").select("id,type,payload").eq("status", "pending").limit(3),
      supabase.from("briefings").select("for_date,content").order("for_date", { ascending: false }).limit(1),
    ]);
    setName(profile?.display_name ?? "");
    setTasks((openTasks ?? []) as Task[]);
    setSuggestions((sugg ?? []) as Suggestion[]);
    setBriefing(((brief ?? [])[0] ?? null) as Briefing | null);
    const total = (all ?? []).length;
    const done = (all ?? []).filter((t) => t.status === "done").length;
    setDonePct(total ? Math.round((done / total) * 100) : 0);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const tone = (p: string) => (p === "urgent" ? "urgent" : p === "high" ? "high" : p === "medium" ? "medium" : "low") as "low" | "medium" | "high" | "urgent";

  return (
    <Screen>
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={tokens.primary} />}>
        <View style={styles.header}>
          <Muted>{today}</Muted>
          <H1>{name ? `${greet}، ${name}` : greet}</H1>
        </View>

        <Card style={{ borderColor: tokens.primary + "55" }}>
          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text style={[styles.statNum, { color: tokens.primary }]}>{tasks.length}</Text>
              <Muted>مهام مفتوحة</Muted>
            </View>
            <View style={styles.stat}>
              <Text style={[styles.statNum, { color: tokens.primary }]}>{donePct}%</Text>
              <Muted>نسبة الإنجاز</Muted>
            </View>
            <View style={styles.stat}>
              <Text style={[styles.statNum, { color: tokens.primary }]}>{suggestions.length}</Text>
              <Muted>اقتراحات</Muted>
            </View>
          </View>
        </Card>

        <Card>
          <H2>ملخص اليوم</H2>
          {briefing?.content?.summary ? (
            <>
              <Body>{briefing.content.summary}</Body>
              {!!briefing.content.focus?.length && (
                <View style={{ marginTop: 8 }}>
                  {briefing.content.focus.slice(0, 3).map((f, i) => (
                    <Muted key={i}>• {f}</Muted>
                  ))}
                </View>
              )}
            </>
          ) : (
            <Muted>أول ملخص لك سيصل صباح الغد.</Muted>
          )}
        </Card>

        <Card>
          <H2>مهام اليوم</H2>
          {tasks.length === 0 ? <Muted>لا مهام مفتوحة.</Muted> : tasks.map((t) => (
            <View key={t.id} style={styles.row}>
              <Body>{t.title}</Body>
              <Badge label={t.priority === "urgent" ? "عاجلة" : t.priority === "high" ? "عالية" : t.priority === "medium" ? "متوسطة" : "منخفضة"} tone={tone(t.priority)} />
            </View>
          ))}
        </Card>

        <Card>
          <H2>اقتراحات MINDOS</H2>
          {suggestions.length === 0 ? <Muted>لا اقتراحات الآن.</Muted> : suggestions.map((s) => (
            <Muted key={s.id}>• {s.type === "deadline_risk" ? `موعد قريب: ${String((s.payload as { title?: string }).title ?? "")}` : s.type}</Muted>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { marginBottom: 16, marginTop: 8 },
  statsRow: { flexDirection: "row-reverse", justifyContent: "space-between" },
  stat: { alignItems: "center", flex: 1 },
  statNum: { fontSize: 24, fontWeight: "800" },
  row: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", paddingVertical: 8, gap: 8 },
});
