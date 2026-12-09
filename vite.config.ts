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
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react-vendor",
              test: /node_modules\/(react|react-dom|react-router|scheduler|use-sync-external-store)\//,
              priority: 40,
            },
            {
              name: "sql-formatter",
              test: /node_modules\/sql-formatter\//,
              priority: 35,
            },
            {
              name: "sql-lang",
              test: /node_modules\/(@codemirror\/lang-sql|@lezer\/)/,
              priority: 32,
            },
            {
              name: "codemirror",
              test: /node_modules\/(@codemirror\/|@uiw\/react-codemirror|crelt|style-mod|w3c-keyname)/,
              priority: 30,
            },
            {
              name: "xyflow",
              test: /node_modules\/(@xyflow\/|d3-)/,
              priority: 30,
            },
            {
              name: "tanstack-query",
              test: /node_modules\/@tanstack\/(react-query|query-core)\//,
              priority: 25,
            },
            {
              name: "tanstack-table",
              test: /node_modules\/@tanstack\/(react-table|table-core)\//,
              priority: 25,
            },
            {
              name: "forms-zod",
              test: /node_modules\/(zod|react-hook-form|@hookform)\//,
              priority: 25,
            },
            {
              name: "base-ui",
              test: /node_modules\/(@base-ui|@floating-ui)\//,
              priority: 20,
            },
            {
              name: "icons",
              test: /node_modules\/lucide-react\//,
              priority: 20,
            },
          ],
        },
      },
    },
  },
});
