"use client";

import { useTranslations } from "next-intl";
import { PALETTES } from "@/lib/theme";
import { useTheme } from "@/components/ThemeProvider";

// Compact palette row for the top bar: one dot per palette, plus a light/dark toggle.
export function ThemeDots() {
  const { palette, setPalette, mode, toggleMode } = useTheme();
  const t = useTranslations("theme");

  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-1.5" role="group" aria-label={t("palette")}>
        {PALETTES.map((p) => (
          <button
            key={p.id}
            onClick={() => setPalette(p.id)}
            title={p.name.ar + " · " + p.name.en}
            aria-label={p.name.en}
            aria-pressed={palette === p.id}
            className="theme-dot"
            style={{
              background: `linear-gradient(135deg, ${p.swatch[1]}, ${p.swatch[2]})`,
              outline: palette === p.id ? "2px solid var(--primary)" : "1px solid var(--card-border)",
              outlineOffset: "2px",
            }}
          />
        ))}
      </div>
      <button onClick={toggleMode} className="theme-mode" aria-label={t("mode")} title={t("mode")}>
        {mode === "dark" ? "☀️" : "🌙"}
      </button>
    </div>
  );
}

// Full picker for the profile page: swatches with names and a live preview.
export function ThemePicker() {
  const { palette, setPalette, mode, setMode } = useTheme();
  const t = useTranslations("theme");

  return (
    <section className="card">
      <h3 className="font-semibold mb-1">{t("title")}</h3>
      <p className="text-dim text-sm mb-4">{t("subtitle")}</p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 mb-4">
        {PALETTES.map((p) => {
          const active = palette === p.id;
          return (
            <button
              key={p.id}
              onClick={() => setPalette(p.id)}
              aria-pressed={active}
              className="palette-card text-start"
              style={{
                borderColor: active ? "var(--primary)" : "var(--card-border)",
                boxShadow: active ? "0 0 0 1px var(--primary)" : "none",
              }}
            >
              <span className="flex items-center gap-2 mb-2">
                <span className="flex gap-1">
                  {p.swatch.map((c) => (
                    <span key={c} className="w-4 h-4 rounded-full block" style={{ background: c }} />
                  ))}
                </span>
                <span className="text-sm font-medium">{p.name.ar}</span>
              </span>
              <span className="text-xs text-dim">{p.name.en}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <span className="text-sm text-dim">{t("mode")}</span>
        {(["dark", "light"] as const).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            aria-pressed={mode === m}
            className="btn-ghost !py-1 !px-3 text-sm"
            style={mode === m ? { borderColor: "var(--primary)", color: "var(--primary)" } : undefined}
          >
            {t(m)}
          </button>
        ))}
      </div>
    </section>
  );
}
