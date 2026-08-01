import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "VERIXC",
        short_name: "VERIXC",
        description: "Campañas promocionales verificables con blockchain",
        theme_color: "#0B1120",
        background_color: "#0B1120",
        display: "standalone",
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        ],
      },
    }),
  ],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/setup-tests.ts",
    // tests/e2e/ contiene specs de @playwright/test (navegador real), no de
    // Vitest; sin esta exclusión, Vitest intenta ejecutarlas también con su
    // propio `test`/`expect` globales e incompatibles, rompiendo la suite.
    exclude: ["**/node_modules/**", "**/dist/**", "tests/e2e/**"],
  },
});
