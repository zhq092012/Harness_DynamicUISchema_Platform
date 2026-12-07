# Preview Shell 阶段变更

## 需求概述

在 `App.vue` 预览区引入统一 `PreviewShell`：宽度档位（Responsive / Desktop / Tablet / Mobile）、全屏预览，Schema 与 Report 共用容器；不改变 UI Schema 协议与 Layout Resolver。

## 文件变更

| 文件 | 变更 |
| ----- | ----- |
| `src/components/preview/previewShellConfig.ts` | 档位常量、`resolvePreviewViewportLayout`、全屏辅助 |
| `src/components/preview/PreviewShell.vue` | Toolbar + Viewport + Fullscreen + slot |
| `src/App.vue` | 预览区内嵌 PreviewShell |
| `tests/previewShell.test.ts` | 档位 CSS、全屏辅助、与 Layout 断点联动 |
| `package.json` | test 脚本增加 previewShell.test.ts |

## 测试记录

| 项 | 结果 |
| ---- | ---- |
| npm test | 通过 · 197 tests · 0 fail |
| npm run build | 通过 · vue-tsc + vite build |
| 浏览器三档 / 全屏 | 需人工验收 |