import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Link, useRouter } from "expo-router";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme-context";
import { Button, Card, H1, Muted, Screen } from "@/components/ui";

export default function Signup() {
  const { tokens } = useTheme();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function signUp() {
    if (busy) return;
    setBusy(true);
    setError("");
    const { error: err } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: name.trim() } },
    });
    setBusy(false);
    if (err) { setError(err.message); return; }
    setDone(true);
  }

  const input = [styles.input, { backgroundColor: tokens.bgSoft, borderColor: tokens.cardBorder, color: tokens.text }];

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.wrap}>
        <Card>
          <H1>MINDOS</H1>
          <Muted>Your life. Your mind. Your AI.</Muted>
          {done ? (
            <Text style={[styles.title, { color: tokens.text }]}>تم إنشاء الحساب. تحقّقي من بريدك لتأكيد الحساب ثم سجّلي الدخول.</Text>
          ) : (
            <>
              <Text style={[styles.title, { color: tokens.text }]}>إنشاء حساب جديد</Text>
              <TextInput style={[...input, { marginTop: 16 }]} placeholder="الاسم" placeholderTextColor={tokens.textDim} value={name} onChangeText={setName} />
              <TextInput style={[...input, { marginTop: 10 }]} placeholder="البريد الإلكتروني" placeholderTextColor={tokens.textDim} autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
              <TextInput style={[...input, { marginTop: 10 }]} placeholder="كلمة المرور" placeholderTextColor={tokens.textDim} secureTextEntry value={password} onChangeText={setPassword} />
              {!!error && <Text style={styles.error}>{error}</Text>}
              <Button label={busy ? "..." : "إنشاء الحساب"} onPress={signUp} disabled={busy || !email || !password} />
            </>
          )}
          <View style={styles.footer}>
            <Muted>لديك حساب؟ </Muted>
            <Link href="/(auth)/login" style={{ color: tokens.primary, fontWeight: "700" }}>تسجيل الدخول</Link>
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, justifyContent: "center" },
  title: { fontSize: 18, fontWeight: "700", marginTop: 20, lineHeight: 26 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, textAlign: "right" },
  error: { color: "#e0483f", marginTop: 10, fontSize: 13 },
  footer: { flexDirection: "row-reverse", justifyContent: "center", alignItems: "center", marginTop: 16 },
});
