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
  },
});
