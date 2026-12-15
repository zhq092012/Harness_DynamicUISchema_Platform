import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";

/**
 * Vite 配置：Vue 3 + TypeScript 前端开发与预览。
 */
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  build: {
    rollupOptions: {
      output: {
        assetFileNames(asset) {
          // Give the module worker a new URL with a widely served JavaScript extension.
          return asset.names.includes("maplibre-gl-worker.mjs")
            ? "assets/[name]-[hash].js"
            : "assets/[name]-[hash][extname]";
        },
      },
    },
  },
  server: {
    port: 7108,
    /** 允许通过局域网 IP 访问前端（如 http://192.168.x.x:5173） */
    host: true,
    proxy: {
      "/api/data": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/api/harness": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/api/cloudmap": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/offline_tiles": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/geo": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
    },
  },
  preview: {
    proxy: {
      "/api/data": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/offline_tiles": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/geo": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/api/harness": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/api/cloudmap": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
    },
  },
});
