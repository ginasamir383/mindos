import React, { useCallback, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme-context";
import { useCached } from "@/lib/cache";
import { Badge, Body, Button, Card, H1, Muted, Offline, Screen } from "@/components/ui";

type Task = {
  id: string;
  title: string;
  status: "todo" | "in_progress" | "done" | "deferred" | "cancelled";
  priority: "low" | "medium" | "high" | "urgent";
  due_at: string | null;
};

export default function Tasks() {
  const { tokens } = useTheme();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const fetcher = useCallback(async () => {
    const { data, error: err } = await supabase
      .from("tasks")
      .select("id,title,status,priority,due_at")
      .neq("status", "cancelled")
      .order("due_at", { nullsFirst: false })
      .order("created_at", { ascending: false });
    if (err) throw new Error(err.message);
    return (data ?? []) as Task[];
  }, []);

  const { data: tasks, refresh, offline } = useCached<Task[]>("tasks", fetcher, []);

  // Coming back to the tab refetches, so a change made on the web shows up here.
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  async function add() {
    if (!title.trim() || busy) return;
    setBusy(true);
    setError("");
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const { error: err } = await supabase.from("tasks").insert({
        user_id: user.id,
        title: title.trim().slice(0, 200),
        priority: "medium",
        source: "manual",
      });
      if (err) setError("مقدرتش أحفظ المهمة. جرّبي تاني.");
      else {
        setTitle("");
        await refresh();
      }
    }
    setBusy(false);
  }

  async function toggle(task: Task) {
    const done = task.status === "done";
    setError("");
    const { error: err } = await supabase
      .from("tasks")
      .update({ status: done ? "todo" : "done", completed_at: done ? null : new Date().toISOString() })
      .eq("id", task.id);
    if (err) setError("مقدرتش أحدّث المهمة. جرّبي تاني.");
    else await refresh();
  }

  const input = [styles.input, { backgroundColor: tokens.bgSoft, borderColor: tokens.cardBorder, color: tokens.text }];
  const tone = (p: string) => (p === "urgent" ? "urgent" : p === "high" ? "high" : p === "medium" ? "medium" : "low") as "low" | "medium" | "high" | "urgent";

  return (
    <Screen>
      <ScrollView>
        <H1>المهام</H1>
        <Muted>{tasks.filter((t) => t.status !== "done").length} مفتوحة · {tasks.filter((t) => t.status === "done").length} مكتملة</Muted>
        {offline && <Offline />}

        <Card style={{ marginTop: 16 }}>
          <TextInput
            style={input}
            placeholder="مهمة جديدة..."
            placeholderTextColor={tokens.textDim}
            value={title}
            onChangeText={setTitle}
            onSubmitEditing={add}
          />
          <Button label={busy ? "..." : "أضيفي مهمة"} onPress={add} disabled={busy || !title.trim()} />
          {!!error && <Muted>{error}</Muted>}
        </Card>

        {tasks.map((t) => (
          <Card key={t.id}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Body>{t.title}</Body>
                <View style={styles.badges}>
                  <Badge label={t.status === "done" ? "مكتملة" : t.status === "in_progress" ? "قيد التنفيذ" : "قائمة"} tone={t.status === "done" ? "low" : "medium"} />
                  <Badge label={t.priority === "urgent" ? "عاجلة" : t.priority === "high" ? "عالية" : t.priority === "medium" ? "متوسطة" : "منخفضة"} tone={tone(t.priority)} />
                </View>
              </View>
              <Button kind="ghost" label={t.status === "done" ? "إرجاع" : "تم"} onPress={() => toggle(t)} />
            </View>
          </Card>
        ))}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, textAlign: "right" },
  row: { flexDirection: "row-reverse", alignItems: "center", gap: 10 },
  badges: { flexDirection: "row-reverse", gap: 6, marginTop: 6 },
});
