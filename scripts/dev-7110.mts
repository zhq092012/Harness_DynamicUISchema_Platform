/** 一键启动 7110 物流演示（跨平台，无需额外依赖） */
process.env.CLOUDMAP_LOCAL_BROWSER_PORT ||= "7110";
process.env.CLOUDMAP_LOCAL_API_PORT ||= "7321";
process.env.CLOUDMAP_LOCAL_PUBLIC_ORIGIN ||= "http://127.0.0.1:7110";
await import("./cloudmap-local.mts");
