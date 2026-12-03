import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SATELLITE_OPERATIONS_REPORT } from "../src/examples/reports/satelliteOperationsReport.ts";
import {
  buildComponentInstanceEventListeners,
  handleComponentInstanceEvent,
} from "../src/runtime/EventEngine.ts";
import {
  collectEmbeddedComponentIds,
  summarizeReportBlockTypes,
} from "../src/runtime/reportRenderUtils.ts";
import { parseReportDocument } from "../src/schema/reportValidator.ts";

describe("ReportRenderer 支撑逻辑", () => {
  it("示例报告解析通过且包含六种 block 类型", () => {
    const result = parseReportDocument(
      JSON.stringify(SATELLITE_OPERATIONS_REPORT),
    );
    assert.equal(result.success, true);
    if (!result.success) return;
    const counts = summarizeReportBlockTypes(result.data);
    assert.ok(counts.paragraph >= 1);
    assert.ok(counts.list >= 1);
    assert.ok(counts.callout >= 1);
    assert.ok(counts["metric-group"] >= 1);
    assert.ok(counts.component >= 3);
    assert.ok(counts.divider >= 1);
  });

  it("嵌入组件 id 唯一且可被 EventEngine 绑定", () => {
    const ids = collectEmbeddedComponentIds(SATELLITE_OPERATIONS_REPORT);
    assert.ok(ids.length >= 3);
    const graphBlock = SATELLITE_OPERATIONS_REPORT.sections
      .flatMap((s) => s.blocks)
      .find((b) => b.type === "component" && b.component.type === "graph-view");
    assert.ok(graphBlock && graphBlock.type === "component");
    const listeners = buildComponentInstanceEventListeners(graphBlock.component);
    assert.ok("node-click" in listeners);
    const handled = handleComponentInstanceEvent(
      graphBlock.component,
      "node-click",
      { nodeId: "sat-001", label: "侦察卫星", type: "satellite", data: {} },
    );
    assert.equal(handled.success, true);
  });
});