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
      },
    }),
  ],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/setup-tests.ts",
  },
});
