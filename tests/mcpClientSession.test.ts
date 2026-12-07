import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isMcpClientTransportActive,
  isMcpNotConnectedError,
} from "../server/providers/mcp/mcpClientSession.ts";

describe("MCP Client 会话辅助", () => {
  it("isMcpClientTransportActive 在 transport 缺失时为 false", () => {
    assert.equal(isMcpClientTransportActive(null), false);
    assert.equal(isMcpClientTransportActive({} as never), false);
    assert.equal(
      isMcpClientTransportActive({ transport: {} } as never),
      true,
    );
  });

  it("isMcpNotConnectedError 识别 SDK 断连文案", () => {
    assert.equal(isMcpNotConnectedError(new Error("Not connected")), true);
    assert.equal(
      isMcpNotConnectedError(new Error("MCP error -32000: Connection closed")),
      true,
    );
    assert.equal(isMcpNotConnectedError(new Error("timeout")), false);
  });
});