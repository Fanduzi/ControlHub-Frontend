import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const backendTarget =
  process.env.CONTROLHUB_DEV_BACKEND_ORIGIN ||
  process.env.CONTROLHUB_API_BASE_URL ||
  "http://127.0.0.1:8080";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "."),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 3100,
    strictPort: true,
    proxy: {
      "/api": {
        target: backendTarget,
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/@xyflow/")) return "xyflow";
          if (id.includes("node_modules/@codemirror/") || id.includes("node_modules/@uiw/react-codemirror") || id.includes("node_modules/sql-formatter")) {
            return "sql-editor";
          }
          if (id.includes("node_modules/@tanstack/")) return "tanstack";
          if (id.includes("node_modules/lucide-react")) return "icons";
        },
      },
    },
  },
});
