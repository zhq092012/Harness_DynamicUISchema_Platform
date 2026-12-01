import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Express, Request, Response } from "express";

/** 离线瓦片允许的缩放级别（与 src/assets/offline_tiles 目录一致） */
const ALLOWED_ZOOMS = new Set([4, 5, 6, 7, 8]);

/**
 * 仓库根目录下的离线 JPEG 瓦片根路径（不建立内存索引，按请求读盘）。
 */
const TILES_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "src",
  "assets",
  "offline_tiles",
);

/**
 * 校验 z/x/y 是否为合法整数且在对应缩放级别范围内。
 *
 * @param z - 缩放级别
 * @param x - 列号
 * @param y - 行号
 */
function isValidTileCoordinate(z: number, x: number, y: number): boolean {
  if (!Number.isInteger(z) || !ALLOWED_ZOOMS.has(z)) {
    return false;
  }
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    return false;
  }
  const upper = 2 ** z;
  return x >= 0 && x < upper && y >= 0 && y < upper;
}

/**
 * 将 GET /offline_tiles/:z/:x/:y.jpg 映射到 src/assets/offline_tiles。
 * 不存在或非法坐标返回 404。
 *
 * @param app - Express 应用实例
 */
export function registerOfflineTileRoutes(app: Express): void {
  app.get(
    "/offline_tiles/:z/:x/:y",
    (req: Request, res: Response): void => {
      const z = Number(req.params.z);
      const x = Number(req.params.x);
      const y = Number(String(req.params.y).replace(/\.jpg$/i, ""));

      if (!isValidTileCoordinate(z, x, y)) {
        res.status(404).type("text/plain").send("Not found");
        return;
      }

      const filePath = path.join(TILES_ROOT, String(z), String(x), `${y}.jpg`);

      if (!filePath.startsWith(TILES_ROOT)) {
        res.status(404).type("text/plain").send("Not found");
        return;
      }

      fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) {
          res.status(404).type("text/plain").send("Not found");
          return;
        }
        res.type("image/jpeg");
        res.sendFile(filePath);
      });
    },
  );
}