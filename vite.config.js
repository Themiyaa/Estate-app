import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate", // checks for a new build on every load, silently updates
      includeAssets: ["favicon.svg"],
      manifest: {
        name: "Kurunda Estate — Land Management",
        short_name: "Kurunda Estate",
        description: "Land, harvest, inventory, and financial ledger for Kurunda Estate",
        theme_color: "#064e3b",
        background_color: "#f5f5f4",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      },
      workbox: {
        // Cache app shell for offline; data itself always goes live to Supabase
        globPatterns: ["**/*.{js,css,html,svg,png,ico}"]
      }
    })
  ]
});
