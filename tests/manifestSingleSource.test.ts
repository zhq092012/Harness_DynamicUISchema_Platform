import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentCatalog } from "../shared/manifests/componentCatalog.ts";
import { componentManifestByType } from "../server/componentManifest.ts";
import { registeredComponentTypes } from "../src/manifests/componentCatalog.ts";

describe("组件 Manifest 单一事实来源", () => {
  it("服务端 HTTP 导出与 shared catalog 为同一引用", () => {
    assert.strictEqual(componentManifestByType, componentCatalog);
  });

  it("前端再导出 registeredComponentTypes 与 shared 键一致", () => {
    assert.deepEqual(
      [...registeredComponentTypes].sort(),
      Object.keys(componentCatalog).sort(),
    );
  });

  it("每个注册组件 type 与 manifest.type 一致", () => {
    for (const [key, manifest] of Object.entries(componentCatalog)) {
      assert.equal(manifest.type, key);
    }
  });
});