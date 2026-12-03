import React, { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme-context";
import { Button, Card, H1, Muted, Screen } from "@/components/ui";

type Msg = { id: string; role: "user" | "assistant"; content: string };

export default function Chat() {
  const { tokens } = useTheme();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const load = useCallback(async () => {
    const { data: conv } = await supabase
      .from("conversations")
      .select("id")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!conv?.id) return;
    setConversationId(conv.id);
    const { data: msgs } = await supabase
      .from("messages")
      .select("id,role,content")
      .eq("conversation_id", conv.id)
      .order("created_at")
      .limit(50);
    setMessages(((msgs ?? []) as Msg[]).filter((m) => m.role === "user" || m.role === "assistant"));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError("");
    setText("");
    setMessages((prev) => [...prev, { id: `local-${Date.now()}`, role: "user", content: body }]);

    const { data, error: fnErr } = await supabase.functions.invoke("ai-chat", {
      body: { message: body, conversation_id: conversationId, locale: "ar", stream: false },
    });

    if (fnErr) {
      setError(fnErr.message);
    } else {
      const reply = (data as { reply?: string })?.reply ?? "";
      if ((data as { conversation_id?: string })?.conversation_id) {
        setConversationId((data as { conversation_id?: string }).conversation_id!);
      }
      if (reply) setMessages((prev) => [...prev, { id: `a-${Date.now()}`, role: "assistant", content: reply }]);
    }
    setBusy(false);
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 100);
  }

  const input = [styles.input, { backgroundColor: tokens.bgSoft, borderColor: tokens.cardBorder, color: tokens.text }];

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <H1>المساعد</H1>
        <Muted>اسألي MINDOS أو اطلبي خطة</Muted>

        <ScrollView ref={scroll} style={{ flex: 1, marginTop: 12 }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          {messages.length === 0 && (
            <Card><Muted>ابدئي بسؤال، مثل: «إيه مهامي النهاردة؟» أو «ضيفي مهمة أتصل بالمورد بكرة».</Muted></Card>
          )}
          {messages.map((m) => (
            <View
              key={m.id}
              style={[
                styles.bubble,
                {
                  alignSelf: m.role === "user" ? "flex-start" : "flex-end",
                  backgroundColor: m.role === "user" ? tokens.primary : tokens.card,
                  borderColor: tokens.cardBorder,
                  borderWidth: m.role === "user" ? 0 : 1,
                },
              ]}
            >
              <Text style={{ color: m.role === "user" ? "#fff" : tokens.text, fontSize: 15, lineHeight: 22 }}>{m.content}</Text>
            </View>
          ))}
          {busy && <Muted>MINDOS يفكر...</Muted>}
          {!!error && <Text style={styles.error}>{error}</Text>}
        </ScrollView>

        <View style={styles.composer}>
          <TextInput
            style={[...input, { flex: 1 }]}
            placeholder="اكتبي رسالة..."
            placeholderTextColor={tokens.textDim}
            value={text}
            onChangeText={setText}
            onSubmitEditing={send}
            multiline
          />
          <Button label={busy ? "..." : "إرسال"} onPress={send} disabled={busy || !text.trim()} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  bubble: { maxWidth: "85%", borderRadius: 16, padding: 12, marginBottom: 8 },
  composer: { flexDirection: "row-reverse", alignItems: "flex-end", gap: 8, marginTop: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, textAlign: "right", maxHeight: 110 },
  error: { color: "#e0483f", fontSize: 13, marginTop: 6 },
});
