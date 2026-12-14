/**
 * 云图轮次：chat 信封无 final 时从会话 messages.fullContent 回退。
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  readLatestCloudMapAssistantAnswerFromMessages,
  resolveCloudMapHarnessTurnAnswer,
} from "../src/cloudmap/resolveCloudMapHarnessTurnAnswer.ts";

test("POST /chat 无 final 时从会话 assistant fullContent 解析红方正文", () => {
  const chatRecord = { status: "done", final: "" };
  const messages = [
    {
      id: "u1",
      role: "user",
      content: "用户问题：\n生成红方方案\n\n用户选中的上一轮内容：\n蓝方条目",
    },
    {
      id: "a1",
      role: "assistant",
      content: "",
      fullContent: "【第 2/2 步 · COA方案生成Agent】\n--- item 1 ---\nsummary: 红方梯次拦截\npruned: false",
    },
  ];
  const resolved = resolveCloudMapHarnessTurnAnswer(chatRecord, messages, "生成红方方案");
  assert.equal(resolved.ok, true);
  if (resolved.ok) {
    assert.match(resolved.content, /红方梯次拦截/);
  }
  assert.equal(
    readLatestCloudMapAssistantAnswerFromMessages(messages, "生成红方方案")?.includes("COA"),
    true,
  );
});