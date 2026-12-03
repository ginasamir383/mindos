import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { PALETTES } from "@/lib/theme";
import { useTheme } from "@/lib/theme-context";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { Body, Button, Card, H1, H2, Muted, Screen } from "@/components/ui";

export default function Profile() {
  const { tokens, palette, mode, setPalette, setMode } = useTheme();
  const { signOut } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [prefs, setPrefs] = useState<Record<string, boolean>>({
    reminders: true, briefing: true, suggestions: true, overdue: true,
  });

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      setEmail(user?.email ?? "");
      if (!user) return;
      const [{ data }, { data: settings }] = await Promise.all([
        supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
        supabase.from("user_settings").select("notification_prefs").eq("user_id", user.id).maybeSingle(),
      ]);
      setName(data?.display_name ?? "");
      const saved = (settings?.notification_prefs ?? {}) as Record<string, boolean>;
      setPrefs({
        reminders: saved.reminders !== false,
        briefing: saved.briefing !== false,
        suggestions: saved.suggestions !== false,
        overdue: saved.overdue !== false,
      });
    })();
  }, []);

  async function togglePref(key: string, value: boolean) {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from("user_settings").upsert({ user_id: user.id, notification_prefs: next });
  }

  return (
    <Screen>
      <ScrollView>
        <H1>حسابي</H1>
        <Muted>{name || "بدون اسم"}</Muted>
        <Muted>{email}</Muted>

        <Card style={{ marginTop: 16 }}>
          <H2>المظهر</H2>
          <Muted>اختاري اللون اللي يريحك. بيتحفظ على حسابك وعلى الجهاز.</Muted>
          <View style={styles.swatches}>
            {PALETTES.map((p) => {
              const active = p.id === palette;
              return (
                <Pressable
                  key={p.id}
                  onPress={() => setPalette(p.id)}
                  accessibilityLabel={p.name.ar}
                  style={[styles.swatch, { borderColor: active ? tokens.text : "transparent" }]}
                >
                  <View style={[styles.swatchInner, { backgroundColor: p.swatch[0] }]}>
                    <View style={[styles.dot, { backgroundColor: p.swatch[1] }]} />
                    <View style={[styles.dot, { backgroundColor: p.swatch[2] }]} />
                  </View>
                  <Text style={{ color: active ? tokens.text : tokens.textDim, fontSize: 11, marginTop: 4, textAlign: "center" }}>
                    {p.name.ar}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.segment}>
            {(["light", "dark"] as const).map((m) => {
              const active = mode === m;
              return (
                <Pressable
                  key={m}
                  onPress={() => setMode(m)}
                  accessibilityLabel={m === "light" ? "الوضع النهاري" : "الوضع الليلي"}
                  style={[styles.segBtn, { borderColor: active ? tokens.primary : tokens.cardBorder, backgroundColor: active ? tokens.primary : "transparent" }]}
                >
                  <Text style={{ color: active ? "#fff" : tokens.textDim, fontWeight: "700", fontSize: 13 }}>
                    {m === "light" ? "نهاري" : "ليلي"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        <Card>
          <H2>التنبيهات</H2>
          <Muted>اختاري اللي يوصلك على الموبايل.</Muted>
          <View style={styles.row}>
            <Muted>الملخص الصباحي</Muted>
            <Switch value={prefs.briefing} onValueChange={(v) => togglePref("briefing", v)} trackColor={{ true: tokens.primary, false: tokens.cardBorder }} thumbColor="#fff" />
          </View>
          <View style={styles.row}>
            <Muted>التذكيرات</Muted>
            <Switch value={prefs.reminders} onValueChange={(v) => togglePref("reminders", v)} trackColor={{ true: tokens.primary, false: tokens.cardBorder }} thumbColor="#fff" />
          </View>
          <View style={styles.row}>
            <Muted>الاقتراحات</Muted>
            <Switch value={prefs.suggestions} onValueChange={(v) => togglePref("suggestions", v)} trackColor={{ true: tokens.primary, false: tokens.cardBorder }} thumbColor="#fff" />
          </View>
          <View style={styles.row}>
            <Muted>المتأخر عن موعده</Muted>
            <Switch value={prefs.overdue} onValueChange={(v) => togglePref("overdue", v)} trackColor={{ true: tokens.primary, false: tokens.cardBorder }} thumbColor="#fff" />
          </View>
        </Card>

        <Card>
          <H2>الخطة</H2>
          <Body>خطتك الحالية: مفتوحة بدون سقف داخل التطبيق.</Body>
        </Card>

        <Button kind="ghost" label="تسجيل الخروج" onPress={signOut} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  swatches: { flexDirection: "row-reverse", flexWrap: "wrap", gap: 10, marginTop: 12 },
  swatch: { width: 72, borderWidth: 2, borderRadius: 14, padding: 4, alignItems: "center" },
  swatchInner: { width: 56, height: 40, borderRadius: 10, flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 4 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  row: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", marginTop: 12, gap: 12 },
  segment: { flexDirection: "row-reverse", gap: 10, marginTop: 14 },
  segBtn: { flex: 1, borderWidth: 1.5, borderRadius: 12, paddingVertical: 10, alignItems: "center" },
});
