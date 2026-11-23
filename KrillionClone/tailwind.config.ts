import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        abyss: "#050a14",
        surface: "#081120",
        deep: "#081120",
        shallow: "#101d33",
        line: {
          DEFAULT: "#1b2c47",
          light: "#2a3c5a",
          muted: "#2a3b59",
        },
        "line-light": "#2a3c5a",
        "line-muted": "#2a3b59",
        foam: "#e8f1ff",
        drift: {
          DEFAULT: "#7d93b8",
          light: "#9eb4d4",
          colorblind: "#dbe5f5",
        },
        "drift-light": "#9eb4d4",
        "drift-colorblind": "#dbe5f5",
        "lumen-cyan": "#4de3ff",
        "light-blue": "#4de3ff",
        "lumen-pink": "#ff5d8f",
        krillion: "#ffd166",
        gold: "#ffd700",
        dusk: "#3b5275",
      },
    },
  },
  plugins: [],
} satisfies Config;

