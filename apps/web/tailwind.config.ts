import type { Config } from "tailwindcss";

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: "#0B1120",
        "surface-secondary": "#111827",
        "brand-primary": "#60A5FA",
        "brand-secondary": "#06B6D4",
        "brand-premium": "#D4AF37",
        success: "#22C55E",
        warning: "#F59E0B",
        danger: "#EF4444",
        "text-primary": "#F8FAFC",
        "text-secondary": "#CBD5E1",
      },
      backgroundImage: {
        "brand-gradient": "linear-gradient(135deg, #60A5FA, #06B6D4)",
      },
      fontFamily: {
        sans: ["Inter", "Geist", "Manrope", "sans-serif"],
      },
      borderRadius: {
        card: "16px",
      },
    },
  },
  plugins: [],
} satisfies Config;
