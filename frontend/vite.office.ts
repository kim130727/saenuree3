import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import pkg from "./package.json";

export default defineConfig({
  root: "office",
  publicDir: false,
  plugins: [react(), tailwindcss()],
  define: { __OFFICE_VERSION__: JSON.stringify(pkg.version) },
  build: { outDir: "../dist-office", emptyOutDir: true, license: { fileName: "licenses.md" } },
});
