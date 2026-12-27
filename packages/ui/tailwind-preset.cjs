/**
 * Shared Tailwind preset for Open8 apps.
 *
 * Consume it from an app's tailwind config:
 *
 *   import uiPreset from "@open8/ui/tailwind-preset";
 *   export default {
 *     presets: [uiPreset],
 *     content: [..., "../../packages/ui/src/**\/*.{ts,tsx}"],
 *   } satisfies Config;
 *
 * Color tokens resolve to the CSS variables defined in `@open8/ui/styles.css`.
 */

const withAlpha = (variable) => `hsl(var(${variable}) / <alpha-value>)`;

/** @type {import("tailwindcss").Config} */
module.exports = {
  darkMode: "class",
  content: [],
  theme: {
    extend: {
      colors: {
        border: withAlpha("--border"),
        input: withAlpha("--input"),
        ring: withAlpha("--ring"),
        background: withAlpha("--background"),
        foreground: withAlpha("--foreground"),
        primary: {
          DEFAULT: withAlpha("--primary"),
          foreground: withAlpha("--primary-foreground"),
        },
        secondary: {
          DEFAULT: withAlpha("--secondary"),
          foreground: withAlpha("--secondary-foreground"),
        },
        muted: {
          DEFAULT: withAlpha("--muted"),
          foreground: withAlpha("--muted-foreground"),
        },
        accent: {
          DEFAULT: withAlpha("--accent"),
          foreground: withAlpha("--accent-foreground"),
        },
        destructive: {
          DEFAULT: withAlpha("--destructive"),
          solid: withAlpha("--destructive-solid"),
          foreground: withAlpha("--destructive-foreground"),
        },
        success: {
          DEFAULT: withAlpha("--success"),
          foreground: withAlpha("--success-foreground"),
          solid: withAlpha("--success-solid"),
          "solid-foreground": withAlpha("--success-solid-foreground"),
        },
        warning: {
          DEFAULT: withAlpha("--warning"),
          foreground: withAlpha("--warning-foreground"),
        },
        info: {
          DEFAULT: withAlpha("--info"),
          foreground: withAlpha("--info-foreground"),
        },
        card: {
          DEFAULT: withAlpha("--card"),
          foreground: withAlpha("--card-foreground"),
        },
        popover: {
          DEFAULT: withAlpha("--popover"),
          foreground: withAlpha("--popover-foreground"),
        },
      },
      /* Controls are 4px, surfaces 8px. People and status dots are round. */
      borderRadius: {
        sm: "3px",
        DEFAULT: "var(--radius)",
        md: "var(--radius)",
        lg: "8px",
        xl: "8px",
        "2xl": "8px",
      },
      fontFamily: {
        sans: ["Public Sans Variable", "system-ui", "sans-serif"],
        display: ["Overpass", "Public Sans Variable", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      /* Only what floats above the page casts a shadow. */
      boxShadow: {
        sm: "none",
        DEFAULT: "none",
        md: "none",
        lg: "0 8px 24px rgb(0 0 0 / 0.35)",
        xl: "0 16px 40px rgb(0 0 0 / 0.45)",
      },
      transitionTimingFunction: {
        "out-expo": "cubic-bezier(0.16, 1, 0.3, 1)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};
