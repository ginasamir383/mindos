// MINDOS theme palettes. Every page reads only these CSS variables, so a
// palette change repaints the whole app consistently (spec: user-selectable
// colors, like the Wird site).
export type Mode = "dark" | "light";

export type Tokens = {
  bg: string;
  bgSoft: string;
  card: string;
  cardBorder: string;
  primary: string;
  primarySoft: string;
  text: string;
  textDim: string;
  gold: string;
  glowA: string;
  glowB: string;
};

export type Palette = {
  id: string;
  name: { en: string; ar: string };
  swatch: [string, string, string];
  dark: Tokens;
  light: Tokens;
};

export const PALETTES: Palette[] = [
  {
    id: "midnight",
    name: { en: "Midnight violet", ar: "بنفسجي ليلي" },
    swatch: ["#0a0f24", "#7c5cff", "#f5c76a"],
    dark: {
      bg: "#0a0f24", bgSoft: "#101736", card: "#141c40", cardBorder: "#232c5c",
      primary: "#7c5cff", primarySoft: "#a78bfa", text: "#eef1ff", textDim: "#9aa3c7",
      gold: "#f5c76a", glowA: "rgba(124,92,255,0.22)", glowB: "rgba(60,80,200,0.18)",
    },
    light: {
      bg: "#f6f7ff", bgSoft: "#ffffff", card: "#ffffff", cardBorder: "#e3e6f5",
      primary: "#6d4de0", primarySoft: "#8b76e8", text: "#161b33", textDim: "#5a6285",
      gold: "#b8862f", glowA: "rgba(124,92,255,0.14)", glowB: "rgba(120,150,255,0.12)",
    },
  },
  {
    id: "emerald",
    name: { en: "Emerald", ar: "زمردي" },
    swatch: ["#04201a", "#10b981", "#d7f5e6"],
    dark: {
      bg: "#04201a", bgSoft: "#06291f", card: "#0a3529", cardBorder: "#14513c",
      primary: "#10b981", primarySoft: "#6ee7b7", text: "#eafaf3", textDim: "#93bfae",
      gold: "#e9c46a", glowA: "rgba(16,185,129,0.22)", glowB: "rgba(20,120,110,0.2)",
    },
    light: {
      bg: "#f2fbf7", bgSoft: "#ffffff", card: "#ffffff", cardBorder: "#d3ece1",
      primary: "#0b8a63", primarySoft: "#3fbb92", text: "#0c231b", textDim: "#4d6f63",
      gold: "#a87a1f", glowA: "rgba(16,185,129,0.14)", glowB: "rgba(80,200,170,0.12)",
    },
  },
  {
    id: "sapphire",
    name: { en: "Sapphire", ar: "أزرق ياقوتي" },
    swatch: ["#06122b", "#3b82f6", "#e0f2fe"],
    dark: {
      bg: "#06122b", bgSoft: "#0a1a3a", card: "#0e2249", cardBorder: "#1d3766",
      primary: "#3b82f6", primarySoft: "#93c5fd", text: "#eaf2ff", textDim: "#96a8c9",
      gold: "#f2c14e", glowA: "rgba(59,130,246,0.22)", glowB: "rgba(40,80,200,0.2)",
    },
    light: {
      bg: "#f3f7ff", bgSoft: "#ffffff", card: "#ffffff", cardBorder: "#dbe6f8",
      primary: "#2563eb", primarySoft: "#60a5fa", text: "#0b1730", textDim: "#54678a",
      gold: "#b07d1a", glowA: "rgba(59,130,246,0.14)", glowB: "rgba(120,170,255,0.12)",
    },
  },
  {
    id: "rose",
    name: { en: "Rose gold", ar: "ذهبي وردي" },
    swatch: ["#1b0b16", "#f43f5e", "#f9d7c3"],
    dark: {
      bg: "#1b0b16", bgSoft: "#241020", card: "#2e1429", cardBorder: "#4a2240",
      primary: "#f43f5e", primarySoft: "#fda4af", text: "#fdeef4", textDim: "#c39cb2",
      gold: "#f0c9a0", glowA: "rgba(244,63,94,0.22)", glowB: "rgba(150,40,90,0.2)",
    },
    light: {
      bg: "#fdf5f7", bgSoft: "#ffffff", card: "#ffffff", cardBorder: "#f3dde4",
      primary: "#d81b4a", primarySoft: "#f472b6", text: "#2a0f1b", textDim: "#7d5b6a",
      gold: "#b3803a", glowA: "rgba(244,63,94,0.14)", glowB: "rgba(240,160,190,0.14)",
    },
  },
  {
    id: "sand",
    name: { en: "Warm sand", ar: "رملي دافئ" },
    swatch: ["#1a140c", "#d97706", "#f6e7c9"],
    dark: {
      bg: "#1a140c", bgSoft: "#221a10", card: "#2b2114", cardBorder: "#4a3a22",
      primary: "#d97706", primarySoft: "#fbbf24", text: "#fbf3e4", textDim: "#c3ae8e",
      gold: "#f5c76a", glowA: "rgba(217,119,6,0.22)", glowB: "rgba(120,80,20,0.2)",
    },
    light: {
      bg: "#fdf8ef", bgSoft: "#ffffff", card: "#ffffff", cardBorder: "#eddfc6",
      primary: "#b45309", primarySoft: "#e2a13c", text: "#241a0d", textDim: "#6f5f47",
      gold: "#a87a1f", glowA: "rgba(217,119,6,0.14)", glowB: "rgba(230,190,120,0.16)",
    },
  },
  {
    id: "graphite",
    name: { en: "Graphite", ar: "رمادي فحمي" },
    swatch: ["#0b0f14", "#22d3ee", "#e2e8f0"],
    dark: {
      bg: "#0b0f14", bgSoft: "#111823", card: "#161f2b", cardBorder: "#26333f",
      primary: "#22d3ee", primarySoft: "#67e8f9", text: "#eef4f8", textDim: "#93a4b3",
      gold: "#e2c07a", glowA: "rgba(34,211,238,0.18)", glowB: "rgba(40,90,120,0.18)",
    },
    light: {
      bg: "#f5f8fa", bgSoft: "#ffffff", card: "#ffffff", cardBorder: "#dde6ec",
      primary: "#0e7490", primarySoft: "#22b8cf", text: "#0f1b24", textDim: "#54687a",
      gold: "#a3822f", glowA: "rgba(34,211,238,0.14)", glowB: "rgba(150,200,220,0.14)",
    },
  },
];

export const DEFAULT_PALETTE = "midnight";
export const DEFAULT_MODE: Mode = "dark";
export const STORAGE_KEY = "mindos.theme";

export function getPalette(id: string | null | undefined): Palette {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0];
}

export function tokensFor(id: string, mode: Mode): Tokens {
  const p = getPalette(id);
  return mode === "light" ? p.light : p.dark;
}

const VAR_MAP: Record<keyof Tokens, string> = {
  bg: "--bg", bgSoft: "--bg-soft", card: "--card", cardBorder: "--card-border",
  primary: "--primary", primarySoft: "--primary-soft", text: "--text", textDim: "--text-dim",
  gold: "--gold", glowA: "--glow-a", glowB: "--glow-b",
};

export function applyTheme(paletteId: string, mode: Mode) {
  if (typeof document === "undefined") return;
  const tokens = tokensFor(paletteId, mode);
  const root = document.documentElement;
  for (const [key, cssVar] of Object.entries(VAR_MAP) as [keyof Tokens, string][]) {
    root.style.setProperty(cssVar, tokens[key]);
  }
  root.dataset.palette = paletteId;
  root.dataset.mode = mode;
  root.classList.toggle("light", mode === "light");
  root.style.colorScheme = mode;
}
