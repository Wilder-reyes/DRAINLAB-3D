import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    fontSize: {
      xs: ["12px", { lineHeight: "1.5" }],
      sm: ["13px", { lineHeight: "1.5" }],
      base: ["14px", { lineHeight: "1.5" }],
      md: ["16px", { lineHeight: "1.5" }],
      lg: ["20px", { lineHeight: "1.35" }],
      xl: ["28px", { lineHeight: "1.2" }],
      "2xl": ["36px", { lineHeight: "1.1" }],
    },
    extend: {
      colors: {
        bg: v("bg"),
        surface: v("surface"),
        elevated: v("elevated"),
        tint: v("tint"),
        line: v("line"),
        fg: v("fg"),
        muted: v("muted"),
        subtle: v("subtle"),
        accent: { DEFAULT: v("accent"), fg: v("accent-fg"), 2: v("accent-2") },
        ai: { DEFAULT: v("ai"), fg: v("ai-fg") },
        risk: {
          nulo: v("risk-nulo"),
          bajo: v("risk-bajo"),
          medio: v("risk-medio"),
          alto: v("risk-alto"),
          critico: v("risk-critico"),
          "bajo-fg": v("risk-bajo-fg"),
          "medio-fg": v("risk-medio-fg"),
          "alto-fg": v("risk-alto-fg"),
          "critico-fg": v("risk-critico-fg"),
        },
        success: v("success"),
        warning: v("warning"),
        danger: v("danger"),
      },
      fontFamily: {
        sans: ['"Inter Variable"', "Inter", "system-ui", "sans-serif"],
        display: ['"Plus Jakarta Sans Variable"', '"Plus Jakarta Sans"', '"Inter Variable"', "sans-serif"],
        mono: ['"Plus Jakarta Sans Variable"', '"Inter Variable"', "sans-serif"],
      },
      opacity: { 8: "0.08", 12: "0.12", 16: "0.16", 24: "0.24", 35: "0.35", 55: "0.55", 72: "0.72", 82: "0.82" },
      borderRadius: { panel: "16px", card: "12px", btn: "10px" },
      boxShadow: {
        panel: "0 1px 2px rgba(16,24,40,.05), 0 12px 32px -8px rgba(16,24,40,.10)",
        lift: "0 2px 4px rgba(16,24,40,.06), 0 18px 40px -10px rgba(16,24,40,.18)",
        glow: "0 0 0 3px rgb(var(--accent) / 0.18)",
      },
      keyframes: {
        shimmer: { "100%": { transform: "translateX(100%)" } },
        "pulse-dot": {
          "0%": { boxShadow: "0 0 0 0 rgb(22 163 74 / .55)" },
          "70%": { boxShadow: "0 0 0 7px rgb(22 163 74 / 0)" },
          "100%": { boxShadow: "0 0 0 0 rgb(22 163 74 / 0)" },
        },
        blink: { "0%,100%": { opacity: "1" }, "50%": { opacity: "0" } },
        sheen: { "0%": { transform: "translateX(-120%) skewX(-20deg)" }, "100%": { transform: "translateX(220%) skewX(-20deg)" } },
        think: { "0%,80%,100%": { transform: "scale(.6)", opacity: ".4" }, "40%": { transform: "scale(1)", opacity: "1" } },
      },
      animation: {
        shimmer: "shimmer 1.6s infinite",
        "pulse-dot": "pulse-dot 1.8s ease-out infinite",
        blink: "blink 1s steps(1) infinite",
        sheen: "sheen 1.1s ease-out",
        think: "think 1.2s ease-in-out infinite",
      },
    },
  },
  plugins: [animate],
} satisfies Config;
