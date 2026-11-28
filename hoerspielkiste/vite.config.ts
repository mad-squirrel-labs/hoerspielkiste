import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const wurzel = fileURLToPath(new URL("./web", import.meta.url));

// Oberfläche: Quellen unter web/, Build nach dist/web (wird vom Server ausgeliefert).
export default defineConfig({
  root: wurzel,
  base: "/",
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL("./dist/web", import.meta.url)),
    emptyOutDir: true,
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8099",
    },
  },
});
