import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["favicon.ico", "apple-touch-icon.png"],
      manifest: {
        name: "VERIXC",
        short_name: "VERIXC",
        description: "Campañas promocionales verificables con blockchain",
        theme_color: "#0B1120",
        background_color: "#0B1120",
        display: "standalone",
        start_url: "/",
        scope: "/",
        lang: "es",
        orientation: "portrait",
        categories: ["finance", "lifestyle"],
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "pwa-maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // La app (HTML/JS/CSS/íconos) funciona sin conexión; los datos NUNCA se guardan en caché:
        // un monto, un estado de pago o un resultado de sorteo viejo sería engañoso.
        navigateFallback: "index.html",
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          { urlPattern: ({ url }) => url.pathname.startsWith("/api/") || url.port === "3000", handler: "NetworkOnly" },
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
