# UI Schema Layout Protocol

## 5.1 需求概述

在保持 UI Schema `version: "1.0"` 的前提下，为根级与组件级增加可选 `layout` 字段，由 Layout Resolver 统一解析后供 `SchemaRenderer` 渲染栅格跨列、行跨距与响应式断点。

## 5.2 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| ----- | ----- | ----- |
| `src/schema/layoutSchema.ts` | 新增 | Zod 页面/组件 layout 契约 |
| `src/runtime/layoutValidation.ts` | 新增 | 布局语义校验（列 span、重复断点） |
| `src/runtime/layoutEngine.ts` | 新增 | Layout Resolver、默认 1.0 回退 |
| `src/registry/fullWidthComponentTypes.ts` | 新增 | 1.0 整行 type 集合（无 .vue 依赖） |
| `src/schema/uiSchema.ts` | 修改 | 可选 layout、parseUiSchema 布局校验 |
| `src/runtime/SchemaRenderer.vue` | 修改 | ResizeObserver + Resolver 输出样式 |
| `src/registry/index.ts` | 修改 | 从独立文件 re-export fullWidth 集合 |
| `tests/layoutEngine.test.ts` | 新增 | 布局协议自动化测试 |
| `package.json` | 修改 | test 脚本包含 layoutEngine.test.ts |

## 5.10 测试记录

| 检查项目 | 执行结果 | 说明 |
| ---- | ---- | ---- |
| npm test | 通过 | 185 tests, 0 fail |
| npm run build | 通过 | vue-tsc + vite build |
| 人工验证 | 未验证 | 需按交付报告手工验收步骤 |