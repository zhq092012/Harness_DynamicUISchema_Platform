# Harness Manifest（单一事实来源）

| 文件 | 用途 |
|------|------|
| `types.ts` | 组件 / DataSource / Action 契约类型 |
| `componentCatalog.ts` | **组件 Manifest 唯一维护处** |

- 前端：`src/manifests/componentCatalog.ts` 再导出给 `@/manifests/*` 使用  
- 服务端：`server/componentManifest.ts` 再导出给 HTTP API 使用  

新增或修改组件能力时，**只改 `componentCatalog.ts`**，前后端与 Agent 工具会自动一致。