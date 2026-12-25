import assert from "node:assert/strict";
import test from "node:test";
import { logisticsAnomalies, logisticsStages, logisticsTasks } from "../src/cloudmap/logisticsDemoData";

test("物流演示包含七个阶段、可回放异常和有效的任务依赖", () => {
  assert.equal(logisticsStages.length, 7);
  assert.ok(logisticsAnomalies.length >= 3);
  assert.ok(logisticsAnomalies.every(item => item.mapReplay));
  const seen = new Set<string>();
  for (const task of logisticsTasks) {
    assert.ok(!seen.has(task.id));
    assert.ok(task.depends.every(id => seen.has(id)), `${task.id} 的依赖必须先定义`);
    assert.ok(task.options.length && task.outputs.length);
    seen.add(task.id);
  }
  for (let stage = 0; stage < logisticsStages.length; stage++) {
    assert.ok(logisticsTasks.some(task => task.stage === stage));
  }
});
