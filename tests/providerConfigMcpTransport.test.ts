import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  loadProviderRuntimeConfig,
  parseMcpTransportKind,
  resolveMcpHttpServerUrl,
} from "../server/providers/providerConfig.ts";

describe("parseMcpTransportKind", () => {
  test("http 别名映射为 streamable-http", () => {
    assert.equal(parseMcpTransportKind("http"), "streamable-http");
    assert.equal(parseMcpTransportKind("streamable-http"), "streamable-http");
    assert.equal(parseMcpTransportKind("stdio"), "stdio");
  });
});

describe("resolveMcpHttpServerUrl", () => {
  test("由 HOST/PORT/PATH 组装；0.0.0.0 在客户端解析为 127.0.0.1", () => {
    assert.equal(
      resolveMcpHttpServerUrl({
        host: "0.0.0.0",
        port: "5182",
        path: "/mcp",
      }),
      "http://127.0.0.1:5182/mcp",
    );
    assert.equal(
      resolveMcpHttpServerUrl({
        connectHost: "192.168.1.10",
        host: "0.0.0.0",
        port: "5182",
        path: "mcp",
      }),
      "http://192.168.1.10:5182/mcp",
    );
    assert.equal(
      resolveMcpHttpServerUrl({ serverUrl: "http://example.com/mcp" }),
      "http://example.com/mcp",
    );
  });
});

describe("loadProviderRuntimeConfig MCP HTTP", () => {
  const keys = [
    "MCP_TRANSPORT",
    "MCP_SERVER_URL",
    "MCP_HTTP_HOST",
    "MCP_HTTP_PORT",
    "MCP_HTTP_PATH",
    "MCP_HTTP_CONNECT_HOST",
    "MCP_HTTP_HEADERS_JSON",
    "MCP_HTTP_BEARER_TOKEN",
    "DATA_PROVIDER",
  ] as const;

  const saved: Partial<Record<(typeof keys)[number], string | undefined>> = {};

  test("HOST/PORT/PATH + Bearer 组装 HTTP 客户端配置", () => {
    for (const key of keys) {
      saved[key] = process.env[key];
    }
    process.env.DATA_PROVIDER = "mcp";
    process.env.MCP_TRANSPORT = "http";
    delete process.env.MCP_SERVER_URL;
    process.env.MCP_HTTP_HOST = "192.168.52.43";
    process.env.MCP_HTTP_PORT = "5182";
    process.env.MCP_HTTP_PATH = "/mcp";
    process.env.MCP_HTTP_BEARER_TOKEN = "harness-mcp-server-token";

    try {
      const config = loadProviderRuntimeConfig();
      assert.equal(config.mcp.http.url, "http://192.168.52.43:5182/mcp");
      assert.equal(config.mcp.http.headers?.Authorization, "Bearer harness-mcp-server-token");
    } finally {
      for (const key of keys) {
        if (saved[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = saved[key];
        }
      }
    }
  });

  test("streamable-http 需要 URL；Bearer 可由 MCP_HTTP_BEARER_TOKEN 注入", () => {
    for (const key of keys) {
      saved[key] = process.env[key];
    }
    process.env.DATA_PROVIDER = "mcp";
    process.env.MCP_TRANSPORT = "http";
    process.env.MCP_SERVER_URL = "http://127.0.0.1:5182/mcp";
    delete process.env.MCP_HTTP_HEADERS_JSON;
    process.env.MCP_HTTP_BEARER_TOKEN = "test-token";

  try {
      const config = loadProviderRuntimeConfig();
      assert.equal(config.mcp.transport, "streamable-http");
      assert.equal(config.mcp.http.url, "http://127.0.0.1:5182/mcp");
      assert.equal(config.mcp.http.headers?.Authorization, "Bearer test-token");
    } finally {
      for (const key of keys) {
        if (saved[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = saved[key];
        }
      }
    }
  });
});