import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { registerCloudMapRoutes } from "../server/cloudmapProxy.ts";
import { registerDataRoutes } from "../server/registerDataRoutes.ts";

test("本地 Mock 数据接口可用，旧云图查询和取数入口已下线", async (t) => {
  const app = express();
  app.use(express.json());
  registerCloudMapRoutes(app);
  registerDataRoutes(app);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const post = (path: string, body: unknown) => fetch(base + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });

  const refresh = await post("/api/data/refresh", {});
  assert.equal(refresh.status, 200);
  const { snapshot, meta } = await refresh.json();
  assert.equal(meta.effectiveProvider, "mock");
  assert.ok(snapshot.satelliteInventory.rows.length > 0);
  const catalog = await (await fetch(base + "/api/data/catalog")).json();
  assert.equal(catalog.catalogOrigin, "demo-static");
  assert.equal((await fetch(base + "/api/data/tools")).status, 404);
  assert.equal((await post("/api/data/provider", { provider: "mcp" })).status, 404);
  assert.equal((await post("/api/cloudmap/scenario", {})).status, 410);
  assert.equal((await post("/api/cloudmap/anomalies", { anomalyTypes: ["EVENT"] })).status, 410);
  assert.equal((await post("/api/cloudmap/anomalies", { unknownFilter: true })).status, 400);
});
