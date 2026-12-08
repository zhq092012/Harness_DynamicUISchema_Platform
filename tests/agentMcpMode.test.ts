import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  parseAgentMcpMode,
  resolveAgentMcpMode,
} from "../server/agentMcpMode.ts";

describe("parseAgentMcpMode", () => {
  test("undefined 默认为 code", () => {
    assert.equal(parseAgentMcpMode(undefined), "code");
  });

  test("空字符串默认为 code", () => {
    assert.equal(parseAgentMcpMode(""), "code");
    assert.equal(parseAgentMcpMode("   "), "code");
  });

  test("code / CODE", () => {
    assert.equal(parseAgentMcpMode("code"), "code");
    assert.equal(parseAgentMcpMode("CODE"), "code");
  });

  test("harness / HARNESS", () => {
    assert.equal(parseAgentMcpMode("harness"), "harness");
    assert.equal(parseAgentMcpMode("HARNESS"), "harness");
  });

  test("非法值抛错", () => {
    assert.throws(() => parseAgentMcpMode("invalid"), /未知的 AGENT_MCP_MODE/);
    assert.throws(() => parseAgentMcpMode("mcp"), /未知的 AGENT_MCP_MODE/);
  });
});

describe("resolveAgentMcpMode", () => {
  const original = process.env.AGENT_MCP_MODE;

  test("读取环境变量", () => {
    process.env.AGENT_MCP_MODE = "harness";
    assert.equal(resolveAgentMcpMode(), "harness");
    delete process.env.AGENT_MCP_MODE;
    assert.equal(resolveAgentMcpMode(), "code");
    if (original === undefined) {
      delete process.env.AGENT_MCP_MODE;
    } else {
      process.env.AGENT_MCP_MODE = original;
    }
  });
});