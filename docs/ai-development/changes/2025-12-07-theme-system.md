# Theme System 阶段代码变更

## 5.1 需求概述

建设统一 Light / Dark / System 主题：语义 CSS Token、单例 `useTheme`、localStorage 持久化、Preview Shell / Schema / Report / 图表适配；不改动 Schema 协议、BindingEngine、EventEngine、Agent 流程。

## 5.2 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| ----- | ----- | ----- |
| `src/styles/theme.css` | 新增 | 语义 Token（页面、文字、边框、图表、Element Plus 桥接） |
| `src/theme/themeState.ts` | 新增 | 偏好解析、resolve、localStorage |
| `src/theme/applyThemeToDocument.ts` | 新增 | `data-theme` 写入 |
| `src/theme/chartTokens.ts` | 新增 | 图表 Token 与 DOM 读取 |
| `src/composables/useTheme.ts` | 新增 | bootstrapTheme、setTheme、themeRevision |
| `src/components/ThemePreferenceControl.vue` | 新增 | 顶栏主题切换 UI |
| `index.html` | 修改 | 首屏内联脚本减 FOUC |
| `src/main.ts` | 修改 | 引入 theme.css、bootstrapTheme |
| `src/App.vue` | 修改 | Token 样式 + ThemePreferenceControl |
| `src/components/preview/PreviewShell.vue` | 修改 | Token 样式（逻辑未改） |
| `src/runtime/ReportRenderer.vue` | 修改 | 报告区 Token |
| `src/runtime/SchemaRenderer.vue` | 修改 | 错误/标题 Token |
| `src/runtime/SchemaComponentInstance.vue` | 修改 | 错误态 Token |
| `src/components/{BarChart,LineChart,PieChart,MetricCard,DataTable}.vue` | 修改 | 表面 Token + 主题 watch 刷新图表 |
| `src/components/barChartOption.ts` | 修改 | 可选 ChartThemeTokens |
| `tests/themeState.test.ts` | 新增 | 主题状态单测 |
| `tests/themeTokens.test.ts` | 新增 | theme.css / chart token 单测 |
| `tests/barChartOption.test.ts` | 修改 | dark tooltip 断言 |
| `package.json` | 修改 | test 脚本纳入 theme 测试 |

## 5.10 测试记录

| 检查项目 | 执行结果 | 说明 |
| ---- | ---- | ---- |
| npm test | 通过 | 206/206 |
| npm run build | 通过 | vue-tsc + vite build |
| 浏览器人工验收 | 未完成 | 自动化浏览器会话中断；需本地 `npm run dev` 手测 |

## 5.11 已知问题

- Map2D、GraphView、SimulationTimeline、HarnessSessionsPanel 等仍有部分硬编码色，后续可逐步 Token 化。
- `npm run build` 会更新 `dist/`；主题交付不应依赖提交 dist。