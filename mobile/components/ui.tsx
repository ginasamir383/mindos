import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/lib/theme-context";

export function Screen({ children, edge = true }: { children: React.ReactNode; edge?: boolean }) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: tokens.bg, paddingTop: edge ? insets.top + 8 : 16, paddingBottom: insets.bottom + 8 },
      ]}
    >
      {children}
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: object }) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.cardBorder }, style]}>
      {children}
    </View>
  );
}

export function H1({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return <Text style={[styles.h1, { color: tokens.text }]}>{children}</Text>;
}

export function H2({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return <Text style={[styles.h2, { color: tokens.text }]}>{children}</Text>;
}

export function Body({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return <Text style={[styles.body, { color: tokens.text }]}>{children}</Text>;
}

export function Muted({ children }: { children: React.ReactNode }) {
  const { tokens } = useTheme();
  return <Text style={[styles.muted, { color: tokens.textDim }]}>{children}</Text>;
}

export function Button({ label, onPress, disabled, kind = "primary" }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  kind?: "primary" | "ghost";
}) {
  const { tokens } = useTheme();
  const primary = kind === "primary";
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        primary
          ? { backgroundColor: tokens.primary, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }
          : { borderColor: tokens.cardBorder, borderWidth: 1, opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={{ color: primary ? "#ffffff" : tokens.text, fontWeight: "700", textAlign: "center" }}>{label}</Text>
    </Pressable>
  );
}

export function Badge({ label, tone = "low" }: { label: string; tone?: "low" | "medium" | "high" | "urgent" }) {
  const { tokens } = useTheme();
  const color = { low: tokens.textDim, medium: "#2f9bd6", high: "#d68a12", urgent: "#e0483f" }[tone];
  return (
    <View style={[styles.badge, { borderColor: `${color}88`, backgroundColor: `${color}22` }]}>
      <Text style={{ color, fontSize: 11, fontWeight: "700" }}>{label}</Text>
    </View>
  );
}

export function Offline() {
  const { tokens } = useTheme();
  return (
    <View style={[styles.offline, { backgroundColor: tokens.card, borderColor: tokens.cardBorder }]}>
      <Text style={{ color: tokens.textDim, fontSize: 12, textAlign: "right" }}>مفيش اتصال — دي آخر نسخة محفوظة على الجهاز</Text>
    </View>
  );
}

export function Loading() {
  const { tokens } = useTheme();
  return (
    <Screen>
      <View style={styles.center}><ActivityIndicator color={tokens.primary} /></View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16 },
  card: { borderRadius: 18, borderWidth: 1, padding: 16, marginBottom: 12 },
  h1: { fontSize: 26, fontWeight: "800", marginBottom: 4, textAlign: "right" },
  h2: { fontSize: 17, fontWeight: "700", marginBottom: 8, textAlign: "right" },
  body: { fontSize: 15, lineHeight: 22, textAlign: "right" },
  muted: { fontSize: 13, textAlign: "right" },
  button: { borderRadius: 14, paddingVertical: 13, paddingHorizontal: 16, marginTop: 8 },
  badge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "flex-start" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  offline: { borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 6, marginTop: 10 },
});
