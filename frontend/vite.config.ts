import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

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
        target: "http://127.0.0.1:8000",
        changeOrigin: false,
      },
      "/approvals": {
        target: "http://127.0.0.1:8000",
        changeOrigin: false,
      },
      "/accounts": {
        target: "http://127.0.0.1:8000",
        changeOrigin: false,
      },
      "/admin": {
        target: "http://127.0.0.1:8000",
        changeOrigin: false,
      },
      "/static": {
        target: "http://127.0.0.1:8000",
        changeOrigin: false,
      },
      "/media": {
        target: "http://127.0.0.1:8000",
        changeOrigin: false,
      },
    },
  },
});
