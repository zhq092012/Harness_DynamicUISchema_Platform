export const INLINE_SCHEMA_DATA_TAG = "<<<HARNESS_SCHEMA_DATA:inline>>>";

export function wantsInlineSchemaData(message: string): boolean {
  return message.includes(INLINE_SCHEMA_DATA_TAG) || /内嵌数据|直接带数据|自包含s*schema|不用.{0,8}mcp|不.{0,5}调用s*mcp/i.test(message);
}

const localSources = new Set(["uiState", "mapLayerState", "simulationState"]);

export function hasRegistryBindings(components: readonly { bindings?: Record<string, { source: string }> }[]): boolean {
  return components.some(component => Object.values(component.bindings ?? {})
    .some(binding => !localSources.has(binding.source)));
}
