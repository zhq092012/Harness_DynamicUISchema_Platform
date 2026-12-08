import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  AGENT_MCP_CONTEXT_BEGIN,
  AGENT_MCP_CONTEXT_END,
  buildAgentMcpGoalContext,
  mergeGoalWithAgentMcpContext,
} from "../server/agentMcpGoalContext.ts";
import { composeHarnessGoal } from "../server/composeAgentGoal.ts";
import { resetDataProviderCache } from "../server/providers/createDataProvider.ts";
import { setDataProviderRuntimeOverride } from "../server/providers/providerConfig.ts";

describe("buildAgentMcpGoalContext", () => {
  const originalProvider = process.env.DATA_PROVIDER;
  const originalAgentMcp = process.env.AGENT_MCP_MODE;

  test("harness 模式跳过本地预取", async () => {
    const result = await buildAgentMcpGoalContext("harness");
    assert.equal(result.localAgentMcpPrefetchAttempted, false);
    assert.equal(result.localAgentMcpPrefetchSucceeded, false);
    assert.equal(result.catalogOrigin, "skipped-harness-mode");
    assert.equal(result.goalAppendix, "");
  });

  test("code + mock 注入静态 catalog", async () => {
    process.env.DATA_PROVIDER = "mock";
    delete process.env.AGENT_MCP_MODE;
    setDataProviderRuntimeOverride(null);
    resetDataProviderCache();

    const result = await buildAgentMcpGoalContext("code");
    assert.equal(result.localAgentMcpPrefetchAttempted, true);
    assert.equal(result.localAgentMcpPrefetchSucceeded, true);
    assert.equal(result.catalogOrigin, "demo-static");
    assert.ok(result.goalAppendix.includes(AGENT_MCP_CONTEXT_BEGIN));
    assert.ok(result.goalAppendix.includes(AGENT_MCP_CONTEXT_END));
    assert.ok(result.goalAppendix.includes("forbiddenSourceAliases"));

    if (originalProvider === undefined) {
      delete process.env.DATA_PROVIDER;
    } else {
      process.env.DATA_PROVIDER = originalProvider;
    }
    if (originalAgentMcp === undefined) {
      delete process.env.AGENT_MCP_MODE;
    } else {
      process.env.AGENT_MCP_MODE = originalAgentMcp;
    }
  });
});

describe("mergeGoalWithAgentMcpContext", () => {
  test("code 模式 goal 含 catalog 块且 harness 文案不同", async () => {
    process.env.DATA_PROVIDER = "mock";
    setDataProviderRuntimeOverride(null);
    resetDataProviderCache();

    const base = composeHarnessGoal("生成指标页", null, {
      generationMode: "data-dashboard",
      agentMcpMode: "code",
    });
    const ctx = await buildAgentMcpGoalContext("code");
    const merged = mergeGoalWithAgentMcpContext(base, ctx);
    assert.ok(merged.includes(AGENT_MCP_CONTEXT_BEGIN));
    assert.ok(base.includes("code 模式下服务端可能在 goal 末尾预置"));

    const harnessGoal = composeHarnessGoal("生成指标页", null, {
      generationMode: "data-dashboard",
      agentMcpMode: "harness",
    });
    assert.ok(harnessGoal.includes("Harness 平台已授权的 MCP Connector"));
    const harnessCtx = await buildAgentMcpGoalContext("harness");
    const harnessMerged = mergeGoalWithAgentMcpContext(harnessGoal, harnessCtx);
    assert.equal(harnessMerged, harnessGoal);
  });
});

describe("Agent MCP 与 Runtime Provider 四种组合", () => {
  const originalProvider = process.env.DATA_PROVIDER;
  const originalAgentMcp = process.env.AGENT_MCP_MODE;

  test("矩阵：Agent 预取仅随 AGENT_MCP_MODE；Registry 仅随 DATA_PROVIDER", async () => {
    const matrix: Array<{
      agentMcpMode: "code" | "harness";
      dataProvider: "mock" | "mcp";
      expectAttempted: boolean;
      expectSucceededWhenMock: boolean;
    }> = [
      { agentMcpMode: "code", dataProvider: "mock", expectAttempted: true, expectSucceededWhenMock: true },
      { agentMcpMode: "code", dataProvider: "mcp", expectAttempted: true, expectSucceededWhenMock: false },
      { agentMcpMode: "harness", dataProvider: "mock", expectAttempted: false, expectSucceededWhenMock: false },
      { agentMcpMode: "harness", dataProvider: "mcp", expectAttempted: false, expectSucceededWhenMock: false },
    ];

    for (const row of matrix) {
      process.env.AGENT_MCP_MODE = row.agentMcpMode;
      process.env.DATA_PROVIDER = row.dataProvider;
      setDataProviderRuntimeOverride(null);
      resetDataProviderCache();

      const ctx = await buildAgentMcpGoalContext(row.agentMcpMode);
      assert.equal(
        ctx.localAgentMcpPrefetchAttempted,
        row.expectAttempted,
        `attempted agent=${row.agentMcpMode} provider=${row.dataProvider}`,
      );
      if (row.dataProvider === "mock" && row.agentMcpMode === "code") {
        assert.equal(ctx.localAgentMcpPrefetchSucceeded, true);
      }
      if (row.agentMcpMode === "harness") {
        assert.equal(ctx.localAgentMcpPrefetchSucceeded, false);
      }

      if (row.dataProvider === "mock") {
        const { loadRegistryWithProvider } = await import(
          "../server/providers/loadRegistryWithProvider.ts"
        );
        await loadRegistryWithProvider();
      }
    }

    if (originalProvider === undefined) {
      delete process.env.DATA_PROVIDER;
    } else {
      process.env.DATA_PROVIDER = originalProvider;
    }
    if (originalAgentMcp === undefined) {
      delete process.env.AGENT_MCP_MODE;
    } else {
      process.env.AGENT_MCP_MODE = originalAgentMcp;
    }
  });
});

describe("Agent MCP 与 Runtime Provider 独立性", () => {
  test("harness Agent 模式下 Runtime 仍可走 mock", async () => {
    process.env.DATA_PROVIDER = "mock";
    setDataProviderRuntimeOverride(null);
    resetDataProviderCache();

    const agentCtx = await buildAgentMcpGoalContext("harness");
    assert.equal(agentCtx.localAgentMcpPrefetchAttempted, false);

    const { loadRegistryWithProvider } = await import(
      "../server/providers/loadRegistryWithProvider.ts"
    );
    const registry = await loadRegistryWithProvider();
    assert.ok(registry.snapshot.satelliteInventory);

    const codeCtx = await buildAgentMcpGoalContext("code");
    assert.equal(codeCtx.localAgentMcpPrefetchSucceeded, true);
  });
});