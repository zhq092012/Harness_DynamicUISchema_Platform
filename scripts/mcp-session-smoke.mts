/**
 * 运行 MCP 会话，测试 MCP 会话的稳定性
 */
import { loadLocalEnv } from "../server/loadEnv.ts";
import { closeDefaultMcpSession, getDefaultMcpSession } from "../server/providers/mcp/mcpClientSession.ts";
import { loadProviderRuntimeConfig } from "../server/providers/providerConfig.ts";
/**
 * 加载本地环境变量
 */
loadLocalEnv();
/**
 * 主函数
 */
async function main(): Promise<void> {
  const config = loadProviderRuntimeConfig();
  /**
   * 获取 MCP 会话
   */
  const session = getDefaultMcpSession(config);
  for (let i = 0; i < 6; i++) {
    /**
     * 获取工具列表
     */
    const tools = await session.listTools();
    /**
     * 获取数据源目录
     */
    const cat = await session.callTool("get_data_source_catalog", {});
    console.log(
      "round",
      i + 1,
      "tools",
      tools.length,
      "catalogError",
      cat.isError === true,
    );
  }
  /**
   * 关闭 MCP 会话
   */
  await closeDefaultMcpSession();
  /**
   * 打印完成
   */
  console.log("done");
}

/**
 * 捕获异常
 */
main().catch((error: unknown) => {
  /**
   * 打印异常
   */
  console.error(error);
  process.exitCode = 1;
});