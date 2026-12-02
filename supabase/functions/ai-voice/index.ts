// MINDOS ai-voice Edge Function (Deno).
// Receives { audio_base64, format?, locale?, speak? } from the app.
// 1. Transcribes the audio with Groq Whisper (whisper-large-v3, ar+en).
// 2. Forwards the transcript to the ai-chat function with the caller's JWT,
//    so the reply and any actions are identical to typed chat.
// 3. Optionally synthesizes the reply with Groq PlayAI TTS (English voices;
//    Arabic TTS pending an external provider key, owner decision).
// Returns { transcript, reply, audio_base64?, memories_saved? }.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const STT_MODEL = "whisper-large-v3";
// Groq Orpheus TTS (free tier, natural voices). English supports vocal
// directions; Arabic is Saudi-dialect (no Egyptian model available yet).
const TTS_EN = { model: "canopylabs/orpheus-v1-english", voice: "autumn" };
const TTS_AR = { model: "canopylabs/orpheus-arabic-saudi", voice: "noura" };
const TTS_CHUNK = 190; // Orpheus input limit is 200 chars
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Missing bearer token" }, 401);

    const groqKey = Deno.env.get("GROQ_API_KEY");
    if (!groqKey) return json({ error: "Voice not configured" }, 500);
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    const body = await req.json().catch(() => null);
    const audioB64 = body?.audio_base64;
    const format = typeof body?.format === "string" ? body.format.slice(0, 10) : "webm";
    const locale = body?.locale === "ar" ? "ar" : "en";
    const speak = body?.speak !== false;
    const conversationId = typeof body?.conversation_id === "string" ? body.conversation_id : null;
    if (typeof audioB64 !== "string" || !audioB64) return json({ error: "audio_base64 required" }, 400);

    const audioBytes = b64ToBytes(audioB64);
    if (!audioBytes.length) return json({ error: "Empty audio" }, 400);
    if (audioBytes.length > MAX_AUDIO_BYTES) return json({ error: "Audio too large" }, 413);

    // 1. Speech to text.
    const form = new FormData();
    form.append("file", new Blob([audioBytes]), `voice.${format}`);
    form.append("model", STT_MODEL);
    form.append("language", locale === "ar" ? "ar" : "en");
    form.append("response_format", "json");
    const stt = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}` },
      body: form,
    });
    if (!stt.ok) return json({ error: `STT failed: ${await stt.text()}` }, 502);
    const transcript = ((await stt.json()).text ?? "").trim();
    if (!transcript) return json({ error: "no_speech", transcript: "" }, 200);

    // 2. Same brain as typed chat (user JWT forwarded, so RLS applies).
    const chat = await fetch(`${supabaseUrl}/functions/v1/ai-chat`, {
      method: "POST",
      headers: {
        Authorization: auth,
        apikey: anonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ message: transcript, locale, stream: false, conversation_id: conversationId }),
    });
    if (!chat.ok) return json({ error: `Chat failed: ${await chat.text()}`, transcript }, 502);
    const chatBody = await chat.json();
    const reply: string = chatBody.reply ?? "";

    // 3. Optional spoken reply (Orpheus, en + ar). Replies are split into
    // <=190-char chunks on sentence boundaries and the WAV PCM concatenated.
    let replyAudio: string | null = null;
    let ttsError: string | null = null;
    if (speak && reply) {
      const { model, voice } = locale === "ar" ? TTS_AR : TTS_EN;
      // Strip markdown/emojis the model shouldn't read aloud.
      const plain = reply
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2705}]/gu, "")
        .replace(/[*_`#>|\u2022-]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 1200);
      const chunks: string[] = [];
      let rest = plain;
      while (rest.length > TTS_CHUNK && chunks.length < 6) {
        let cut = Math.max(rest.lastIndexOf(". ", TTS_CHUNK), rest.lastIndexOf("! ", TTS_CHUNK), rest.lastIndexOf("? ", TTS_CHUNK), rest.lastIndexOf(". ", TTS_CHUNK), rest.lastIndexOf("، ", TTS_CHUNK), rest.lastIndexOf(" ", TTS_CHUNK));
        if (cut < 40) cut = TTS_CHUNK;
        chunks.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1).trim();
      }
      if (rest) chunks.push(rest);
      // Parse each WAV properly: the data chunk is not always at byte 44.
      const parseWav = (wav: Uint8Array): { head: Uint8Array; pcm: Uint8Array } | null => {
        for (let i = 12; i < wav.length - 8; i++) {
          if (wav[i] === 0x64 && wav[i + 1] === 0x61 && wav[i + 2] === 0x74 && wav[i + 3] === 0x61) { // "data"
            const size = new DataView(wav.buffer, wav.byteOffset + i + 4, 4).getUint32(0, true);
            return { head: wav.slice(0, i + 8), pcm: wav.slice(i + 8, i + 8 + size) };
          }
        }
        return null;
      };
      const pcms: Uint8Array[] = [];
      let head: Uint8Array | null = null;
      // Egyptian Arabic via ElevenLabs when configured (free tier is small, so
      // cap the text). Any failure falls through to the Orpheus voice below.
      const elKey = Deno.env.get("ELEVENLABS_API_KEY");
      const elVoice = Deno.env.get("ELEVENLABS_VOICE_ID") ?? "MIXwxNqbg3MHwtN3K5hb";
      if (locale === "ar" && elKey) {
        try {
          const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${elVoice}?output_format=pcm_24000`, {
            method: "POST",
            headers: { "xi-api-key": elKey, "Content-Type": "application/json" },
            body: JSON.stringify({ text: plain.slice(0, 500), model_id: "eleven_multilingual_v2" }),
          });
          if (r.ok) {
            const pcm = new Uint8Array(await r.arrayBuffer());
            if (pcm.length > 2000) {
              const hdr = new Uint8Array(44);
              const dv = new DataView(hdr.buffer);
              const w = (o: number, t: string) => { for (let i = 0; i < 4; i++) hdr[o + i] = t.charCodeAt(i); };
              w(0, "RIFF"); dv.setUint32(4, 36 + pcm.length, true); w(8, "WAVE"); w(12, "fmt ");
              dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
              dv.setUint32(24, 24000, true); dv.setUint32(28, 48000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
              w(36, "data"); dv.setUint32(40, pcm.length, true);
              const out = new Uint8Array(44 + pcm.length);
              out.set(hdr, 0); out.set(pcm, 44);
              replyAudio = bytesToB64(out);
            }
          }
        } catch { /* fall back to Orpheus */ }
      }
      if (!replyAudio) for (const text of chunks) {
        const tts = await fetch("https://api.groq.com/openai/v1/audio/speech", {
          method: "POST",
          headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model, voice, input: text, response_format: "wav" }),
        });
        if (!tts.ok) { ttsError = `${tts.status}: ${(await tts.text()).slice(0, 300)}`; break; }
        const parsed = parseWav(new Uint8Array(await tts.arrayBuffer()));
        if (!parsed) { ttsError = "unparseable wav"; break; }
        if (!head) head = parsed.head;
        pcms.push(parsed.pcm);
      }
      if (!replyAudio && !ttsError && head && pcms.length) {
        const total = pcms.reduce((n, p) => n + p.length, 0);
        const out = new Uint8Array(head.length + total);
        out.set(head, 0);
        // Patch RIFF size and the data-chunk size for the concatenated PCM.
        new DataView(out.buffer).setUint32(4, out.length - 8, true);
        new DataView(out.buffer).setUint32(head.length - 4, total, true);
        let off = head.length;
        for (const p of pcms) { out.set(p, off); off += p.length; }
        replyAudio = bytesToB64(out);
      }
    }

    return json({
      transcript,
      reply,
      conversation_id: chatBody.conversation_id ?? conversationId,
      audio_base64: replyAudio,
      tts_error: ttsError,
      memories_saved: chatBody.memories_saved ?? [],
    });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
