import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { loadLocalEnv } from "../server/loadEnv.ts";

describe("loadLocalEnv", () => {
  test("默认用 .env 覆盖已有 DATA_PROVIDER", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "load-env-"));
    const envPath = path.join(dir, ".env");
    fs.writeFileSync(envPath, "DATA_PROVIDER=mock\n", "utf8");

    const original = process.env.DATA_PROVIDER;
    process.env.DATA_PROVIDER = "old-value";
    try {
      loadLocalEnv(envPath);
      assert.equal(process.env.DATA_PROVIDER, "mock");
    } finally {
      if (original === undefined) {
        delete process.env.DATA_PROVIDER;
      } else {
        process.env.DATA_PROVIDER = original;
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});