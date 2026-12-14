import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  parseGenerationModeFromHarnessText,
  resolveGenerationModeForConversation,
  resolveUserPromptForConversation,
  stripHarnessAppendedGoal,
} from "../src/agent/userPromptFromConversation.ts";

describe("stripHarnessAppendedGoal", () => {
  test("截断 generationMode 及之后内容", () => {
    const raw = `生成态势页

<<<HARNESS_GENERATION_MODE:situation-dashboard>>>
本次为态势监控大屏`;
    assert.equal(stripHarnessAppendedGoal(raw), "生成态势页");
  });

  test("保留纯用户文本", () => {
    const text = "生成一个卫星态势监控页面，采用响应式布局。";
    assert.equal(stripHarnessAppendedGoal(text), text);
  });
});

describe("resolveUserPromptForConversation", () => {
  test("优先本地 schemaHistory 中的 userMessage", () => {
    const prompt = resolveUserPromptForConversation({
      bucket: {
        conversationId: "conv_1",
        title: "标题",
        currentSchemaText: "{}",
        schemaHistory: [
          {
            versionId: "v1",
            conversationId: "conv_1",
            userMessage: "本地保存的需求原文",
            uiSchemaText: "{}",
            componentTypes: [],
            createdAt: new Date().toISOString(),
          },
        ],
        createdAt: "",
        updatedAt: "",
      },
      messages: [{ role: "user", content: "上游消息应被忽略" }],
    });
    assert.equal(prompt, "本地保存的需求原文");
  });

  test("无本地历史时使用 user 消息并去 goal 后缀", () => {
    const prompt = resolveUserPromptForConversation({
      messages: [
        {
          role: "user",
          content: "生成看板\n\n<<<HARNESS_GENERATION_MODE:data-dashboard>>>",
        },
      ],
      conversationTitle: "短标题",
    });
    assert.equal(prompt, "生成看板");
  });
});

describe("resolveGenerationModeForConversation", () => {
  test("优先 lastGenerationMode", () => {
    const mode = resolveGenerationModeForConversation({
      bucket: {
        conversationId: "c1",
        title: "t",
        currentSchemaText: null,
        lastGenerationMode: "data-dashboard",
        schemaHistory: [],
        createdAt: "",
        updatedAt: "",
      },
      messages: [],
    });
    assert.equal(mode, "data-dashboard");
  });

  test("有云图 schema 版本时不因提问含「轨迹」推断为态势大屏", () => {
    const mode = resolveGenerationModeForConversation({
      bucket: {
        conversationId: "c1",
        title: "有哪些全部的轨迹",
        currentSchemaText: null,
        schemaHistory: [
          {
            versionId: "v1",
            generationMode: "cloudmap",
            artifactKind: "assistant-message",
            schemaText: "",
            componentCount: 0,
            createdAt: "",
            cloudMapTurnStatus: "success",
          },
        ],
        createdAt: "",
        updatedAt: "",
      },
      messages: [],
      restoredPrompt: "有哪些全部的轨迹？",
    });
    assert.equal(mode, "cloudmap");
  });

  test("从 user 消息解析模式标记", () => {
    const mode = resolveGenerationModeForConversation({
      messages: [
        {
          role: "user",
          content: "需求\n<<<HARNESS_GENERATION_MODE:situation-dashboard>>>",
        },
      ],
    });
    assert.equal(mode, "situation-dashboard");
  });
});

describe("parseGenerationModeFromHarnessText", () => {
  test("解析 report 产物标记", () => {
    assert.equal(
      parseGenerationModeFromHarnessText("<<<HARNESS_ARTIFACT_MODE:business-report>>>"),
      "report",
    );
  });
});