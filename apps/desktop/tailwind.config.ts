import type { Config } from "tailwindcss";
import uiPreset from "@openten8/ui/tailwind-preset";

export default {
  presets: [uiPreset],
  content: [
    "./src/renderer/index.html",
    "./src/renderer/**/*.{ts,tsx}",
    "../../packages/ui/src/**/*.{ts,tsx}",
    "../../packages/app-shell/src/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {}
  },
  plugins: []
} satisfies Config;
