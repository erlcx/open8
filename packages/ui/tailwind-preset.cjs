/**
 * Shared Tailwind preset for OpenTen8 apps.
 *
 * Consume it from an app's tailwind config:
 *
 *   import uiPreset from "@openten8/ui/tailwind-preset";
 *   export default {
 *     presets: [uiPreset],
 *     content: [..., "../../packages/ui/src/**\/*.{ts,tsx}"],
 *   } satisfies Config;
 *
 * Color tokens resolve to the CSS variables defined in `@openten8/ui/styles.css`.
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
          foreground: withAlpha("--destructive-foreground"),
        },
        success: {
          DEFAULT: withAlpha("--success"),
          foreground: withAlpha("--success-foreground"),
        },
        warning: {
          DEFAULT: withAlpha("--warning"),
          foreground: withAlpha("--warning-foreground"),
        },
        info: {
          DEFAULT: withAlpha("--info"),
          foreground: withAlpha("--info-foreground"),
        },
        cms: {
          DEFAULT: withAlpha("--cms"),
          foreground: withAlpha("--cms-foreground"),
        },
        cad: {
          DEFAULT: withAlpha("--cad"),
          foreground: withAlpha("--cad-foreground"),
        },
        radio: {
          DEFAULT: withAlpha("--radio"),
          foreground: withAlpha("--radio-foreground"),
        },
        card: {
          DEFAULT: withAlpha("--card"),
          foreground: withAlpha("--card-foreground"),
        },
        popover: {
          DEFAULT: withAlpha("--popover"),
          foreground: withAlpha("--popover-foreground"),
        },
        sidebar: {
          DEFAULT: withAlpha("--sidebar"),
          foreground: withAlpha("--sidebar-foreground"),
          border: withAlpha("--sidebar-border"),
          accent: withAlpha("--sidebar-accent"),
          "accent-foreground": withAlpha("--sidebar-accent-foreground"),
        },
      },
      /*
       * Square. `--radius` is 0, and the named steps stay mapped to it so a
       * future change is one token away — but nothing in the system should be
       * reaching for roundness. `rounded-full` is still available and still
       * correct for things that are genuinely circular: status dots, presence
       * indicators, avatars, and the marketing site's pill CTAs.
       */
      borderRadius: {
        DEFAULT: "var(--radius)",
        lg: "var(--radius)",
        md: "var(--radius)",
        sm: "var(--radius)",
        xl: "var(--radius)",
        "2xl": "var(--radius)",
        "3xl": "var(--radius)",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      /*
       * The tracking scale is load-bearing. Editorial type reads as designed
       * because it is tracked in — the bigger it gets, the tighter it goes —
       * and because small uppercase labels are tracked out to compensate.
       */
      letterSpacing: {
        display: "-0.045em",
        heading: "-0.03em",
        snug: "-0.02em",
        label: "0.08em",
      },
      /*
       * Display sizes clamp so they stay large without overflowing. Line height
       * and tracking ship with the size — a display heading set at the wrong
       * leading stops being a display heading.
       */
      fontSize: {
        "display-sm": ["clamp(1.75rem,3.4vw,2.75rem)", { lineHeight: "1", letterSpacing: "-0.03em" }],
        "display-md": ["clamp(2.2rem,5.5vw,4.5rem)", { lineHeight: "0.95", letterSpacing: "-0.04em" }],
        "display-lg": ["clamp(2.5rem,7vw,6.5rem)", { lineHeight: "0.92", letterSpacing: "-0.045em" }],
        "display-xl": ["clamp(3rem,10.5vw,11rem)", { lineHeight: "0.86", letterSpacing: "-0.045em" }],
      },
      /*
       * Shadow policy: flat surfaces do not cast shadows. Depth comes from the
       * hairline and the surface ramp, so the small shadows are neutralised
       * here rather than hunted down at ~30 call sites across the apps.
       *
       * Only genuinely floating layers — menus, dialogs, popovers, dragged CAD
       * panels — get elevation, and they get it as a deep ambient shadow that
       * reads as distance from the page rather than as a raised card.
       */
      boxShadow: {
        sm: "none",
        DEFAULT: "none",
        md: "none",
        lg: "0 24px 60px -20px rgb(0 0 0 / 0.85)",
        xl: "0 32px 80px -24px rgb(0 0 0 / 0.9)",
        "2xl": "0 50px 120px -40px rgb(0 0 0 / 0.95)",
      },
      transitionTimingFunction: {
        /* The site's easing. Everything that settles into place uses it. */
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
