export function resolveDataProviderKind(): "mock" {
  const configured = process.env.DATA_PROVIDER?.trim();
  if (configured && configured !== "mock") {
    throw new Error("DATA_PROVIDER 仅支持 mock，请更新环境配置");
  }
  return "mock";
}
