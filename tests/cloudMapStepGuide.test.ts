/**
 * 结果图选中节点后，问答框应直接进入下一步，不必再点步骤条。
 */
import assert from "node:assert/strict";
import test from "node:test";
import { guideStepAfterAnalysisKind, readStepGuideItem } from "../src/cloudmap/cloudMapStepGuide.ts";

test("选中异常或威胁后下一步是分析意图", () => {
  assert.equal(guideStepAfterAnalysisKind("anomaly"), "intent");
  assert.equal(guideStepAfterAnalysisKind("threat"), "intent");
  assert.equal(readStepGuideItem("intent").question, "分析意图");
});

test("每一步选中后都有对应的下一步问法", () => {
  assert.equal(guideStepAfterAnalysisKind("event"), "anomaly");
  assert.equal(guideStepAfterAnalysisKind("infrastructure"), "anomaly");
  assert.equal(guideStepAfterAnalysisKind("trajectory"), "anomaly");
  assert.equal(guideStepAfterAnalysisKind("intent"), "blue");
  assert.equal(guideStepAfterAnalysisKind("blue"), "red");
  assert.equal(guideStepAfterAnalysisKind("red"), "assessment");
  assert.equal(guideStepAfterAnalysisKind("assessment"), null);
});
