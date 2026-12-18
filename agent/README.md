# 深度分析 · 前端联调交付包

> 面向：新前端页面开发同事
> 目标：接入现有 agent-platform 后端（智能体框架与 15 步 / 97 次 agent 调用能力不变），
> 只做**新前端页面**的接口联调。
> 后端地址（联调环境）：`http://192.168.52.57:18080/` —— 请向后端同事确认实际 host。
> 全部接口与静态资源已带 `Access-Control-Allow-Origin: *`，支持 `OPTIONS` 预检，无鉴权。

---

## 1. 最少要拿到的东西

其实**只给一个地址 + 两份文档就能开工**：SDK 已由后端托管，无需拷贝文件。

```html
<script src="http://192.168.52.57:18080/deep-analysis-sdk.js"></script>
```

若前端项目需要打包、离线开发或内网隔离，再用本包里的 SDK 文件。

## 2. 本包文件清单

| 文件                           | 是否必须   | 用途                                                                       |
| ------------------------------ | ---------- | -------------------------------------------------------------------------- |
| `deep-analysis-sdk.js`         | 建议给     | 浏览器联调 SDK（UMD，零依赖），后端同路径 `/deep-analysis-sdk.js` 也有一份 |
| `deep-analysis-sdk.mjs`        | 建议给     | ESM 入口，Vite / React / Vue 用                                            |
| `DEEP_ANALYSIS_API.md`         | **必须给** | 完整接口文档：路由、参数、响应字段、SSE 事件、错误码、curl 速查            |
| `DEEP_ANALYSIS_INTEGRATION.md` | **必须给** | 联调策略：三种部署形态、baseUrl/CORS、状态同步、UI 映射、自检清单、FAQ     |
| `deep-analysis-console.html`   | 建议给     | 可直接打开的联调基线页，也是抄 UI 逻辑的参考实现                           |
| `bootstrap.sample.json`        | 可选       | `GET /bootstrap` 的真实返回快照（已清空 runs），无后端时当 mock 数据用     |

**不需要给前端的文件**（后端内部实现，给了也无用）：
`src/server.py`、`src/deep_analysis.py`、`src/db.py`、`src/config.py`、
`integration/deep_analysis_client.py`（Python 客户端是给后端 BFF 同事的）、
`ui/deep-analysis.html`（旧页面，不是新页面样板）。

---

## 3. 五分钟接入

### 3.1 引入 SDK（二选一）

```html
<!-- 跨域直连 / 同源托管：UMD 全局 DeepAnalysisSDK -->
<script src="http://<host>:18080/deep-analysis-sdk.js"></script>
```

```js
// Vite / React / Vue：ESM
import {
  createClient,
  createViewModel,
} from "http://<host>:18080/deep-analysis-sdk.mjs";
// 或把本包文件放进 public/ 后：import { createClient } from '/deep-analysis-sdk.mjs'
```

### 3.2 握手自检（只读，不跑流程）

```js
const client = DeepAnalysisSDK.createClient({
  baseUrl: "http://<host>:18080", // 跨域时必须显式传，不要用相对路径 /api/...
  onEvent: (ev) => console.log(ev.type, ev.step_id || ev.key || ""),
});
const boot = await client.bootstrap();
// boot.contract.total_steps = 15, total_calls = 97
// boot.steps → 画步骤条；boot.presets → 下拉框；boot.runs → 刷新恢复
```

后端不通时可先用本包 `bootstrap.sample.json` 顶上，先把 UI 骨架跑通再接真接口。

### 3.3 建批次 + 选驱动方式

```js
const run = await client.createRunFromPreset("epic_roar"); // 或 createRun(anomalies, caseName)
const runId = run.run_id; // 存 localStorage / 路由参数

// 自动：一键跑完全流程
await client.runAll(runId, { onEvent: renderProgress });

// 手动：按钮点一次推进一步
await client.nextStep(runId, { onEvent: renderProgress });
```

### 3.4 用 ViewModel 驱动 UI（推荐，省去自己解析事件）

```js
const vm = DeepAnalysisSDK.createViewModel({
  steps: boot.steps,
  totalCalls: 97,
});
vm.subscribe((state) => render(state)); // React: setState({...state})
await client.runAll(runId, { viewModel: vm });
// vm.state：steps/currentStep/progress/calls/outputs/deliverables/status/autoRunning/...
```

### 3.5 取最终结果

```js
const result = await client.getResult(runId);
result.deliverables.blue_plan; // 蓝方方案（27 章）
result.deliverables.red_plan; // 红方方案（27 章）
result.deliverables.assessment; // { consistency, adversary, summary }
```

---

## 4. 联调前先确认这 6 项（都不跑真实流程，毫秒级）

1. `GET /api/health` → `status=ok`
2. `GET /api/deep-analysis/bootstrap` → `contract.total_steps=15`、`total_calls=97`、`steps` 15 项
3. Console 里 `typeof DeepAnalysisSDK.createClient === 'function'`
4. `OPTIONS /api/deep-analysis/runs` → 204，且带 `Access-Control-Allow-Headers`
5. `GET /deep-analysis-sdk.mjs` → `Content-Type: application/javascript`
6. `POST /api/deep-analysis/runs` 建空跑批次 → 拿到 `run_id`，`GET /runs/{id}` 有 `steps[15]`、`current_step="s0"`

或直接用 `deep-analysis-console.html`：填入后端地址点「连接自检」，以上结果一屏可见。

---

## 5. 最容易踩的 5 个坑

| 现象                      | 原因 / 处理                                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 新页面 `/api/...` 404     | 用了相对路径；跨域必须配 `baseUrl` 为后端绝对地址                                                                           |
| CORS 预检失败             | `Content-Type: application/json` 的 POST 会触发 OPTIONS；后端已放行 `Content-Type, Accept, Authorization, X-Requested-With` |
| SSE 收不到事件 / 流不结束 | 网关需 `proxy_buffering off` + `proxy_read_timeout 3600s`；用 `Accept: text/event-stream`；后端已在流末关闭连接             |
| ESM import 被拒           | `.mjs` 的 MIME 必须是 `application/javascript`，别把 UMD 的 `.js` 当 ESM 入口                                               |
| 刷新后步骤条回到 0        | 用 `getRun` + `vm.hydrate()` 恢复，不要重新 `createRun`                                                                     |

其它：

- 自动与手动**共用同一个 run_id**，可混用；服务端已落库，支持断点续跑
- `cancel` 只在**步骤边界**生效（当前步跑完落库后停），已完成产出保留
- `client.abortAll()` 只断前端读流，**不会**停止后端步骤；要停止调 `client.cancel(runId)`
- 产出 key（`S5.plan_doc`、`RED.response_doc`、`BLUE.ch.*`、`ASSESS.*`…）是契约，**只能读、不能改**
- 全流程约 20~30 分钟，不要给 `fetch` 设短超时

---

## 6. 文档导航

- 接口字段 / SSE 事件 / 错误码 / curl → `DEEP_ANALYSIS_API.md`
- 部署形态 / Nginx 配置 / 状态同步策略 / UI 映射 / FAQ → `DEEP_ANALYSIS_INTEGRATION.md`
- SDK 全部方法 → `DEEP_ANALYSIS_API.md` 第 8 节（SDK 方法 ↔ 接口对照表）
- 参考实现 → `deep-analysis-console.html`（自动/手动、重试、停止、断点恢复、三方案面板）
