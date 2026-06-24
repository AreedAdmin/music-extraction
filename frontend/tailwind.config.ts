import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // App surface palette (dark)
        surface: {
          DEFAULT: "#0b0f17", // page background
          raised: "#111726", // cards
          overlay: "#171f30", // popovers / hovered cards
          border: "#222b3d",
        },
        brand: {
          DEFAULT: "#7c5cff", // indigo/violet accent
          hover: "#6b49ff",
          subtle: "#1b1740",
        },
        // Per-stem colors — shared by badges, waveforms, track headers.
        // Keep in sync with lib/stems.ts STEM_META.
        stem: {
          vocals: "#f472b6",
          drums: "#fb923c",
          bass: "#a78bfa",
          guitar: "#34d399",
          piano: "#60a5fa",
          other: "#94a3b8",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(124,92,255,0.4), 0 8px 30px rgba(124,92,255,0.15)",
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
      },
      animation: {
        "fade-in": "fade-in 0.25s ease-out",
        shimmer: "shimmer 1.5s infinite",
      },
    },
  },
  plugins: [],
};

export default config;
