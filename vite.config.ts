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

  /**
   * SDK 的全部 REST + SSE 接口走同一代理；SSE 单步最长数分钟、全流程 20~30 分钟，
   * 因此关闭缓冲并放宽超时。SDK 以 location.origin 为 baseUrl，无需跨域配置。
   */
  const deepAnalysisProxy: ProxyOptions = {
    target: DEEP_ANALYSIS_PROXY_TARGET,
    changeOrigin: true,
    proxyTimeout: 3_600_000,
    timeout: 3_600_000,
    headers: { Connection: "" },
    configure: (proxy) => {
      proxy.on("proxyRes", (proxyRes) => {
        proxyRes.headers["x-accel-buffering"] = "no";
        proxyRes.headers["cache-control"] = "no-cache, no-transform";
      });
    },
  };
  const proxy = {
    "^/api/deep-analysis(/|$)": deepAnalysisProxy,
    "^/api/health$": deepAnalysisProxy,
  };
  return mergeConfig(config, { server: { proxy }, preview: { proxy } });
});
