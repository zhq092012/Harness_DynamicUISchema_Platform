import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { loadLocalEnv } from "../server/loadEnv.ts";

describe("loadLocalEnv", () => {
  test("默认用 .env 覆盖已有 MCP_TRANSPORT", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "load-env-"));
    const envPath = path.join(dir, ".env");
    fs.writeFileSync(envPath, "MCP_TRANSPORT=streamable-http\n", "utf8");

    const original = process.env.MCP_TRANSPORT;
    process.env.MCP_TRANSPORT = "stdio";
    try {
      loadLocalEnv(envPath);
      assert.equal(process.env.MCP_TRANSPORT, "streamable-http");
    } finally {
      if (original === undefined) {
        delete process.env.MCP_TRANSPORT;
      } else {
        process.env.MCP_TRANSPORT = original;
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});