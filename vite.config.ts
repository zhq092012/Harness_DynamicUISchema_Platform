import { defineConfig, type Plugin, type ProxyOptions } from "vite";
import vue from "@vitejs/plugin-vue";
import { cp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";

/**
 * Vite 配置：Vue 3 + TypeScript 前端开发与预览。
 */
const apiProxy: ProxyOptions = {
  target: "http://127.0.0.1:3001",
  changeOrigin: true,
  proxyTimeout: 3_600_000,
  timeout: 3_600_000,
};

function aircraftCesiumAssets(): Plugin {
  const cesiumRoot = fileURLToPath(new URL("./node_modules/cesium/Build/Cesium/", import.meta.url));
  let enabled = false;
  return {
    name: "aircraft-cesium-assets",
    apply: "build",
    configResolved(config) {
      enabled = !config.build.ssr && config.env.VITE_CLOUDMAP_LOCAL_DEMO !== "1";
    },
    async writeBundle(output) {
      if (!enabled) return;
      const destination = resolve(output.dir ?? "dist", "aircraft-cesium");
      await Promise.all(["Assets", "ThirdParty", "Workers"].map(directory =>
        cp(join(cesiumRoot, directory), join(destination, directory), { recursive: true }),
      ));
    },
  };
}

export default defineConfig({
  plugins: [vue(), aircraftCesiumAssets()],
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
    port: 7104,
    /** 允许通过局域网 IP 访问前端（如 http://192.168.x.x:5173） */
    host: true,
    proxy: {
      "/api/session": apiProxy,
      "/api/auth": apiProxy,
      "/api/business": apiProxy,
      "/api/deep-analysis": apiProxy,
      "/api/health": apiProxy,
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
      "/api/session": apiProxy,
      "/api/auth": apiProxy,
      "/api/business": apiProxy,
      "/api/deep-analysis": apiProxy,
      "/api/health": apiProxy,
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
