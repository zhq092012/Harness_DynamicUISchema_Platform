import assert from "node:assert/strict";
import test from "node:test";
import {
  isGreenfieldUiSchemaPageRequest,
  shouldUseBaselineForAgentSchemaCommit,
} from "../shared/agent/uiSchemaGoalMode.ts";

test("生成运营监控大屏为零基整页", () => {
  const message =
    "生成一个卫星运营监控大屏：顶部 4 个 metric-card 绑定 satelliteOverview；中间一块柱状图绑定 satelliteTypeStats；底部 data-table 绑定 satelliteView。默认 4 列栅格。";
  assert.equal(isGreenfieldUiSchemaPageRequest(message), true);
  assert.equal(shouldUseBaselineForAgentSchemaCommit(message, true, "data-dashboard"), false);
});

test("柱状图改横向为增量", () => {
  const message = "将卫星类型柱状图改为横向柱状图，其他组件和数据绑定保持不变。";
  assert.equal(isGreenfieldUiSchemaPageRequest(message), false);
  assert.equal(shouldUseBaselineForAgentSchemaCommit(message, true, "situation-dashboard"), true);
});

test("生成页面为零基", () => {
  assert.equal(isGreenfieldUiSchemaPageRequest("生成页面"), true);
});