import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Express, Request, Response } from "express";

/**
 * world.geojson 在仓库中的固定路径（只读，不按请求解析内容）。
 */
const WORLD_GEOJSON_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "assets",
  "world.geojson",
);

/**
 * 注册世界 Admin-0 GeoJSON 静态访问：GET /geo/world.geojson
 *
 * @param app - Express 应用
 */
export function registerWorldGeoJsonRoute(app: Express): void {
  app.get("/geo/world.geojson", (_req: Request, res: Response): void => {
    if (!WORLD_GEOJSON_PATH.startsWith(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."))) {
      res.status(404).type("text/plain").send("Not found");
      return;
    }

    fs.stat(WORLD_GEOJSON_PATH, (err, stat) => {
      if (err || !stat.isFile()) {
        res.status(404).type("text/plain").send("Not found");
        return;
      }
      res.type("application/geo+json");
      res.sendFile(WORLD_GEOJSON_PATH);
    });
  });
}