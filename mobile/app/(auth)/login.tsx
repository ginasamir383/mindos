import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Link, useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme-context";
import { Button, Card, H1, Muted, Screen } from "@/components/ui";

export default function Login() {
  const { tokens } = useTheme();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signIn() {
    if (busy) return;
    setBusy(true);
    setError("");
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) { setError(err.message); return; }
    router.replace("/(tabs)");
  }

  const input = [styles.input, { backgroundColor: tokens.bgSoft, borderColor: tokens.cardBorder, color: tokens.text }];

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.wrap}>
          <Card>
            <H1>MINDOS</H1>
            <Muted>Your life. Your mind. Your AI.</Muted>
            <Text style={[styles.title, { color: tokens.text }]}>مرحبًا بعودتك</Text>
            <Muted>سجّلي الدخول إلى عقلك الرقمي</Muted>

            <TextInput
              style={[...input, { marginTop: 16 }]}
              placeholder="البريد الإلكتروني"
              placeholderTextColor={tokens.textDim}
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />
            <TextInput
              style={[...input, { marginTop: 10 }]}
              placeholder="كلمة المرور"
              placeholderTextColor={tokens.textDim}
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
            {!!error && <Text style={styles.error}>{error}</Text>}
            <Button label={busy ? "..." : "تسجيل الدخول"} onPress={signIn} disabled={busy || !email || !password} />
            <View style={styles.footer}>
              <Muted>ليس لديك حساب؟ </Muted>
              <Link href="/(auth)/signup" style={{ color: tokens.primary, fontWeight: "700" }}>إنشاء حساب</Link>
            </View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, justifyContent: "center" },
  title: { fontSize: 20, fontWeight: "700", marginTop: 24 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, textAlign: "right" },
  error: { color: "#e0483f", marginTop: 10, fontSize: 13 },
  footer: { flexDirection: "row-reverse", justifyContent: "center", alignItems: "center", marginTop: 16 },
});
