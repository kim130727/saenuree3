import { loadEnv, defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const target = loadEnv("development", ".", "DJANGO_DEV_").DJANGO_DEV_ORIGIN || "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Keep each WASM worker URL relative to its package during development.
  optimizeDeps: {
    exclude: ["@betteroffice/docx", "@betteroffice/xlsx", "@betteroffice/pptx",
      "@betteroffice/docx-react", "@betteroffice/xlsx-react", "@betteroffice/pptx-react"],
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target,
        changeOrigin: false,
      },
      "/approvals": {
        target,
        changeOrigin: false,
      },
      "/accounts": {
        bypass(req) {
          if (req.method === "GET" && /^\/accounts\/(login|signup)\/?(?:\?|$)/.test(req.url || "")) {
            return "/index.html";
          }
        },
        target,
        changeOrigin: false,
      },
      "/admin": {
        target,
        changeOrigin: false,
      },
      "/static": {
        target,
        changeOrigin: false,
      },
      "/media": {
        target,
        changeOrigin: false,
      },
    },
  },
});
