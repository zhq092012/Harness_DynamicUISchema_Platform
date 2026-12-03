import assert from "node:assert/strict";
import test from "node:test";
import { isolateSchemaJson } from "../src/agent/schemaText.ts";
import { extractUiSchemaText } from "../src/agent/extractUiSchemaText.ts";
import { parseUiSchema } from "../src/schema/uiSchema.ts";

const schema = {
  version: "1.0",
  title: "页面",
  components: [
    {
      id: "total",
      type: "metric-card",
      props: { title: "卫星总数", unit: "颗", status: "normal" },
      bindings: { value: { source: "satelliteOverview", path: "total" } },
    },
  ],
};
const json = JSON.stringify(schema);

test("纯 JSON", () => {
  const result = isolateSchemaJson(json, "final_answer");
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.jsonText, json);
});

test("JSON 围栏", () => {
  const result = isolateSchemaJson("```json\n" + json + "\n```", "final_answer");
  assert.equal(result.ok, true);
});

test("JSON 前有说明", () => {
  const result = isolateSchemaJson("已修改柱状图。\n```json\n" + json + "\n```", "final_answer");
  assert.equal(result.ok, true);
});

test("JSON 后有说明", () => {
  const result = isolateSchemaJson("```json\n" + json + "\n```\n以上是完整 Schema。", "final_answer");
  assert.equal(result.ok, true);
});

test("前后都有说明", () => {
  const result = isolateSchemaJson(
    "说明\n```json\n" + json + "\n```\n结束",
    "final_answer",
  );
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(JSON.parse(result.jsonText).title, "页面");
});

test("多个 JSON 代码块", () => {
  const result = isolateSchemaJson("```json\n{}\n```\n```json\n{}\n```", "final_answer");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /多个 JSON/);
});

test("多个不同类型代码块", () => {
  const result = isolateSchemaJson("```json\n" + json + "\n```\n```js\nconst a = 1\n```", "final_answer");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /不同类型/);
});

test("不完整代码块但 JSON 完整时可恢复", () => {
  const result = isolateSchemaJson("```json\n" + json, "final_answer");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.doesNotThrow(() => JSON.parse(result.jsonText));
  }
});

test("不完整围栏且 JSON 截断仍失败", () => {
  const result = isolateSchemaJson("```json\n{\"version\":\"1.0\",\"title\"", "final_answer");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /不完整/);
});

test("正文夹杂反引号但末尾 JSON 完整可恢复", () => {
  const noisy = "说明：使用 ```json 输出。\n```json\n" + json + "\n";
  const result = isolateSchemaJson(noisy, "final_answer");
  assert.equal(result.ok, true);
});

test("非法 JSON", () => {
  const extracted = extractUiSchemaText({
    status: "done",
    final_answer: "{\"version\":}",
  });
  assert.equal(extracted.ok, false);
  if (!extracted.ok) {
    assert.match(
      extracted.error,
      /JSON 解析失败|未解析出|不完整|缺少可解析的 final_answer/,
    );
  }
});

test("空字符串", () => {
  const result = isolateSchemaJson("  ", "final_answer");
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.error, /为空/);
});

test("JSON 合法但 Schema 非法", () => {
  const parsed = parseUiSchema("{\"version\":\"1.0\",\"title\":\"x\"}");
  assert.equal(parsed.success, false);
});

test("说明文字夹杂裸 JSON 对象时可提取", () => {
  const result = isolateSchemaJson(
    "修改完成，完整 Schema 如下：\n" + json + "\n请查收。",
    "final_answer",
  );
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(JSON.parse(result.jsonText).version, "1.0");
});

test("JSON 和 Schema 均合法", () => {
  const isolated = isolateSchemaJson("请看\n```json\n" + json + "\n```\n完毕", "final_answer");
  assert.equal(isolated.ok, true);
  if (!isolated.ok) return;
  const parsed = parseUiSchema(isolated.jsonText);
  assert.equal(parsed.success, true);
});

test("final_answer 不完整时从 messages 回退", () => {
  const extracted = extractUiSchemaText({
    status: "done",
    final_answer: "说明如下。\n```json\n",
    messages: [
      { role: "user", content: "改页面" },
      { role: "assistant", content: "```json\n" + json + "\n```" },
    ],
  });
  assert.equal(extracted.ok, true);
  if (extracted.ok) {
    assert.equal(JSON.parse(extracted.uiSchemaText).title, "页面");
  }
});
