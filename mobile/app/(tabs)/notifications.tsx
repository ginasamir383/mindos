import React, { useCallback } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { supabase } from "@/lib/supabase";
import { useCached } from "@/lib/cache";
import { Body, Button, Card, H1, Muted, Offline, Screen } from "@/components/ui";

type Notification = { id: string; type: string; title: string; body: string | null; read_at: string | null; created_at: string };

export default function Notifications() {
  const fetcher = useCallback(async () => {
    const { data, error } = await supabase
      .from("notifications")
      .select("id,type,title,body,read_at,created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return (data ?? []) as Notification[];
  }, []);

  const { data: items, refresh, offline } = useCached<Notification[]>("notifications", fetcher, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  async function markRead(id: string) {
    await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
    await refresh();
  }

  return (
    <Screen>
      <ScrollView>
        <H1>التنبيهات</H1>
        <Muted>{items.filter((i) => !i.read_at).length} غير مقروء</Muted>
        {offline && <Offline />}

        {items.length === 0 && <Card style={{ marginTop: 16 }}><Muted>لا شيء هنا بعد. التذكيرات والملخصات ستظهر هنا.</Muted></Card>}

        {items.map((n) => (
          <Card key={n.id} style={n.read_at ? undefined : { borderColor: "#7c5cff" }}>
            <Body>{n.title}</Body>
            {!!n.body && <Muted>{n.body}</Muted>}
            <View style={styles.row}>
              <Muted>{new Date(n.created_at).toLocaleString("ar-EG", { dateStyle: "medium", timeStyle: "short" })}</Muted>
              {!n.read_at && <Button kind="ghost" label="علّمي كمقروء" onPress={() => markRead(n.id)} />}
            </View>
          </Card>
        ))}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", marginTop: 8, gap: 8 },
});
