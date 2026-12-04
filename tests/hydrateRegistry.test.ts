import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hydrateRegistryFromSnapshot } from "../src/data/hydrateRegistry.ts";
import {
  satelliteInventory,
  satelliteOverview,
  satelliteTrend,
  satelliteTypeStats,
} from "../src/data/mockData.ts";

describe("hydrateRegistryFromSnapshot", () => {
  it("写入 reactive Store 且不改变 Schema 绑定 path", () => {
    hydrateRegistryFromSnapshot({
      satelliteOverview: { total: 200, normal: 180, abnormal: 20, coverage: 88 },
      satelliteTypeStats: { rows: [{ category: "测试", count: 9 }] },
      satelliteTrend: { rows: [{ time: "12:00", normal: 1, abnormal: 2 }] },
      satelliteInventory: {
        rows: [{ id: "X", name: "新星", type: "科学", status: "正常" }],
      },
    });
    assert.equal(satelliteOverview.total, 200);
    assert.equal(satelliteTypeStats.rows[0]?.category, "测试");
    assert.equal(satelliteTrend.rows[0]?.time, "12:00");
    assert.equal(satelliteInventory.rows[0]?.id, "X");
  });
});