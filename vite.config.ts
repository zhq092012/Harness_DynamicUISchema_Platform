import { defineConfig, loadEnv, mergeConfig, type ProxyOptions } from "vite";
import vue from "@vitejs/plugin-vue";
import { fileURLToPath, URL } from "node:url";

/**
 * Vite 配置：Vue 3 + TypeScript 前端开发与预览。
 */
const config = defineConfig({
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

export default defineConfig(({ mode }) => {
  const { DEEP_ANALYSIS_PROXY_TARGET } = loadEnv(mode, process.cwd(), "DEEP_ANALYSIS_");
  if (!DEEP_ANALYSIS_PROXY_TARGET) return config;

  const bootstrapProxy: ProxyOptions = {
    target: DEEP_ANALYSIS_PROXY_TARGET,
    changeOrigin: true,
    proxyTimeout: 5_000,
    bypass: (request) => request.method === "GET" ? undefined : false,
  };
  const proxy = { "^/api/deep-analysis/bootstrap$": bootstrapProxy };
  return mergeConfig(config, { server: { proxy }, preview: { proxy } });
});
