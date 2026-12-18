# 深度分析 · 新前端页面联调集成策略

> **边界先说清楚**：后端仍然是当前这套 `agent-platform` 智能体框架与能力，
> 15 步 / 32 波次 / 97 次 agent 调用、`StepRunner` 波次并发引擎、`deep_analysis_runs`
> 与 `deep_analysis_calls` 落库、`/api/deep-analysis/*` 全部保持不变。
> 所谓"集成到别的系统"**不是**把能力搬走、不是另起微服务、更不是让外部系统复刻一套编排，
> 而是：**别的系统做一个新的前端页面，用这套现成后端做接口联调**。
> 本文档给出联调策略，接口字段详见 `docs/DEEP_ANALYSIS_API.md`。

- 后端地址：`http://192.168.52.57:18080/`（默认端口，`PORT` 环境变量可改）
- 原页面：`GET /deep-analysis.html`（保留不动）
- 新页面联调基线：`GET /deep-analysis-console.html`
- 浏览器 SDK：`GET /deep-analysis-sdk.js`（UMD）、`GET /deep-analysis-sdk.mjs`（ESM）
- 全部接口与静态资源均带 `Access-Control-Allow-Origin: *`，已支持 `OPTIONS` 预检
- 无鉴权；对外暴露时由网关 / 反向代理统一加鉴权

---

## 1. 集成边界与职责划分

| 层                                                                    | 归属           | 是否改动                                              |
| --------------------------------------------------------------------- | -------------- | ----------------------------------------------------- |
| 模型服务（vLLM）、agent 能力码映射、`AgentManager.run`                | 现有后端       | 不动                                                  |
| 15 步定义 `STEP_SPECS`、波次并发 `StepRunner`、`run_step` / `run_all` | 现有后端       | 不动                                                  |
| 批次状态、调用产出、断点续跑、取消、重试                              | 现有后端       | 不动                                                  |
| `/api/deep-analysis/*` REST + SSE 协议                                | 现有后端       | 不动                                                  |
| **联调握手聚合接口** `GET /bootstrap`                                 | 现有后端       | 新增（只读聚合，不含任何流程能力）                    |
| **浏览器联调 SDK** `/deep-analysis-sdk.js`                            | 新增前端适配层 | 新增                                                  |
| **新前端页面**                                                        | 别的系统       | 由对方实现，可基于 `/deep-analysis-console.html` 起步 |

一句话：**后端只多了一个只读握手接口和一份可直接引用的 SDK 文件，流程能力零改动。**
新页面拿到的仍是原来那些 agent 逐个返回的产出，最终仍是蓝方方案、红方方案、评估方案。

---

## 2. 三种联调部署形态

### 形态 A：跨域直连（联调期最省事，推荐先用这个）

新前端页面跑在自己的 dev server（如 `http://192.168.52.43:7108`），直接请求 `http://192.168.52.57:18080`。

```
新页面 (http://192.168.52.43:7108)  ── fetch / SSE ──>  agent-platform (18080)
                         <── CORS: * ─────
```

要点：

- SDK 用绝对地址引入：`<script src="http://<host>:18080/deep-analysis-sdk.js"></script>`
  或 `import { createClient } from 'http://<host>:18080/deep-analysis-sdk.mjs'`
- 创建客户端时必须显式传 `baseUrl`，**不要沿用页面的相对路径 `/api/...`**
  （原 `deep-analysis.html` 用的是相对路径，新页面跨域时必须改）
  ```js
  const client = DeepAnalysisSDK.createClient({
    baseUrl: "http://127.0.0.1:18080",
  });
  ```
- `Content-Type: application/json` 的 POST 会触发 `OPTIONS` 预检，后端已实现 `do_OPTIONS`
  并返回 `204` + `Access-Control-Allow-Headers: Content-Type, Accept, Authorization, X-Requested-With`
- SSE 是 `fetch` 流式读取（`text/event-stream`），不走 `EventSource`，因此不受 `EventSource`
  只能 GET 的限制；跨域下 `fetch` 读流同样受 CORS 允许

### 形态 B：新页面托管到本服务 `ui/` 目录（同源）

把新页面构建产物放进 `ui/`（或整页单文件），由 `_static()` 托管，此时 `baseUrl` 可省略，
SDK 自动按 `location.origin` 推断，`/api/...` 相对路径也能直接用。
适合新页面尚未独立部署时先跑通联调。

### 形态 C：反向代理同域（生产推荐）

```
新前端 /  ────────────────>  Nginx  ── /           ──> 新前端静态资源
          <────────────────          ── /api/...    ──> agent-platform:18080
```

Nginx 关键配置（SSE 必须关缓冲）：

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:18080;
    proxy_http_version 1.1;
    proxy_buffering off;              # 必须，否则 SSE 事件被缓冲
    proxy_read_timeout 3600s;         # 全流程约 20~30 分钟
    proxy_set_header Connection "";
}
```

同域后 `baseUrl` 用 `location.origin` 即可，无 CORS、无需预检。

> 三种形态下**后端接口与产出完全一致**，新页面只需要切换 `baseUrl`，
> 不需要改任何业务代码。

---

## 3. 新页面接入五步

### 第 1 步：引入 SDK 并握手自检

```html
<script src="http://127.0.0.1:18080/deep-analysis-sdk.js"></script>
<script>
  const client = DeepAnalysisSDK.createClient({
    baseUrl: 'http://127.0.0.1:18080',
    onEvent: ev => console.log(ev.type, ev.step_id || ev.key || '')
  });
  const boot = await client.bootstrap();
  // boot = { health, presets, steps, runs, contract, api_prefix, sdk_path, ... }
</script>
```

`GET /api/deep-analysis/bootstrap` 是本次为联调新增的唯一后端接口，一次返回：

- `health`：服务状态、provider、model、模型连通性
- `presets`：预设案例列表（可直接给下拉框）
- `steps`：15 步定义（画步骤条 / 下一步按钮 / 依赖校验）
- `runs`：历史批次（用于刷新后恢复现场）
- `contract`：协议契约（step_ids、total_calls=97、两种模式、两种协议、SSE 事件名、
  deliverables 名称、状态枚举）

新页面启动时调一次即可完成"接口是否通、版本是否匹配、步骤条怎么画"的自检，
**不需要跑任何真实流程**。

### 第 2 步：创建批次（或恢复已有批次）

```js
// 方式一：用预设（联调最常用）
const preset = await client.preset("epic_roar");
const run = await client.createRun(preset.anomalies, preset.case_name);
// 方式二：快捷
const run = await client.createRunFromPreset("epic_roar");
// 方式三：刷新恢复
await client.getRun(savedRunId);
```

返回的 `run.run_id` 是新页面后续所有请求的唯一凭据，建议存 `localStorage` / 路由参数。
**自动与手动共用同一个 run_id、同一份落库产出**，可以混用。

### 第 3 步：选驱动方式

| 方式           | SDK 方法                          | 后端接口                                   | 适用场景                                 |
| -------------- | --------------------------------- | ------------------------------------------ | ---------------------------------------- |
| 自动跑完全流程 | `runAll(runId, opts)`             | `POST /runs/{id}/run-all`                  | 一键跑完，SSE 实时进度                   |
| 一步到位自动   | `auto(anomalies, caseName, opts)` | `POST /api/deep-analysis/auto`             | 不想管建批次，`auto_start` 事件带 run_id |
| 手动下一步     | `nextStep(runId, opts)`           | `POST /runs/{id}/steps/{current_step}/run` | 用户确认后再推进                         |
| 手动指定步     | `runStep(runId, stepId, opts)`    | 同上                                       | 自己控制步序                             |
| 重试失败 key   | `retryStep(runId, stepId)`        | `POST .../steps/{id}/retry`                | 步骤 `partial` 时只补跑失败项            |
| 停止自动       | `cancel(runId)`                   | `POST /runs/{id}/cancel`                   | 当前步骤结束后停                         |

```js
// 自动
await client.runAll(runId, { onEvent: renderProgress, concurrency: 6 });

// 手动：按钮点一次推进一步
await client.nextStep(runId, { onEvent: renderProgress });
```

所有执行接口默认 SSE；传 `{ mode: 'json' }` 则同步阻塞直接返回结果对象
（适合新页面的后端 BFF 层调用，浏览器端长流程不建议）。

### 第 4 步：把事件流映射到新页面 UI

不要自己解析 SSE 帧，SDK 已封装 `stream()`。更简单的是直接用 `createViewModel()`，
它把事件归约成单一 `state`，React / Vue 订阅即可：

```js
const vm = DeepAnalysisSDK.createViewModel({
  steps: boot.steps,
  totalCalls: 97,
});
const unsubscribe = vm.subscribe((state) => setState({ ...state })); // React
await client.runAll(runId, { viewModel: vm }); // 自动喂事件
```

`vm.state` 关键字段 → 新页面控件映射：

| state 字段                                        | 建议控件                                                   |
| ------------------------------------------------- | ---------------------------------------------------------- |
| `steps[].status` / `currentStep`                  | 步骤条、当前步高亮、"下一步 N/15 · 名称"                   |
| `progress` / `doneCalls` / `totalCalls`           | 进度条、调用计数                                           |
| `calls[key]`                                      | agent 卡片列表（code / status / elapsed / answer / error） |
| `outputs`（key → 正文）                           | 文书浏览器，按 key 前缀分组                                |
| `deliverables`                                    | 蓝方方案 / 红方方案 / 评估方案三个面板                     |
| `autoRunning` / `status` / `stoppedAt` / `reason` | 按钮禁用态、停止提示、失败原因                             |
| `events` / `lastEvent`                            | 事件日志、调试面板                                         |

刷新恢复用两个方法补齐现场（不需要重跑）：

```js
vm.hydrate(await client.getRun(runId)); // 步骤状态 + 进度
vm.hydrateResult(await client.getResult(runId)); // 全部产出 + deliverables
```

### 第 5 步：取最终结果

```js
const result = await client.getResult(runId);
result.deliverables.blue_plan; // 蓝方方案（27 章拼接）
result.deliverables.red_plan; // 红方方案（27 章拼接）
result.deliverables.assessment; // { consistency, adversary, summary }
// 或按 key 前缀取部分产出
const blue = await client.getOutputs(runId, "BLUE.ch.");
```

---

## 4. 状态同步策略（联调时最容易踩坑的部分）

1. **SSE 优先，轮询兜底**
   - 正常：执行接口的 SSE 事件流驱动 UI（`call_start` → `call_done` → `step_done`）
   - 代理/网关不支持流：改用 `{ mode: 'json' }` 或 `pollStatus(runId, 2000, onTick)`，
     配合 `vm.hydrate()` 刷新步骤状态
   - SDK 的 `stream()` 用 `fetch` + `getReader()` 按 `\n\n` 分帧，`AbortController` 可中断；
     注意 `abortAll()` 只断开前端读流，**不会停止后端正在跑的步骤**，要停止请调 `cancel()`

2. **断点续跑是服务端能力，新页面不要自己补跑**
   - 每次调用完成即落库 `deep_analysis_calls(run_id, key)`，重跑时已 `done` 且有正文的 key 自动跳过
   - 页面刷新后只需 `getRun` + `getResult` 恢复，再点"自动跑完全流程"会从断点继续
   - 某步 `partial`：`retryStep` 只补失败 key；`run-all` 默认 `retry_partial=true` 会自动补一次

3. **取消只在步骤边界生效**
   - `cancel` 后当前步骤跑完并落库才停，`run_all_done.status = "cancelled"`、
     `stopped_at` 是下一待执行步骤，已完成产出全部保留

4. **SSE 结束标志**
   - 手动单步：以 `step_done` 为结束（后端已设 `close_connection = True`，流会正常 EOF）
   - 自动全流程：以 `run_all_done` 为结束；异常以 `step_error` 事件返回（HTTP 状态已是 200）
   - `auto` 接口的 `run_id` 从 `auto_start` 事件拿，SDK 提供 `pickRunId(streamResult)`

5. **长连接超时**
   - 全流程并发 6 约 20~30 分钟，逐章单步约 7 分钟
   - 网关 / Nginx `read timeout ≥ 3600s`，且 `proxy_buffering off`（响应头已带 `X-Accel-Buffering: no`）
   - 前端不要给 `fetch` 设短超时；`mode=json` 会一直占用连接

---

## 5. 新页面最小可运行骨架

```html
<script src="http://127.0.0.1:18080/deep-analysis-sdk.js"></script>
<script type="module">
  const client = DeepAnalysisSDK.createClient({
    baseUrl: "http://127.0.0.1:18080",
  });
  const boot = await client.bootstrap();
  const vm = DeepAnalysisSDK.createViewModel({ steps: boot.steps });
  vm.subscribe((s) => console.log(s.currentStep, s.progress, s.status));

  const run = await client.createRunFromPreset("epic_roar");

  // 手动模式：按钮点一次走一步
  document.querySelector("#next").onclick = () =>
    client.nextStep(run.run_id, { viewModel: vm });
  // 自动模式：一键跑完
  document.querySelector("#auto").onclick = async () => {
    await client.runAll(run.run_id, { viewModel: vm });
    const r = await client.getResult(run.run_id);
    console.log(
      r.deliverables.blue_plan,
      r.deliverables.red_plan,
      r.deliverables.assessment,
    );
  };
</script>
```

完整可运行参考：`ui/deep-analysis-console.html`（新页面联调基线，含地址配置、握手自检、
步骤条、事件流、agent 产出、结果 JSON、三方案面板，自动/手动双模式与重试、停止、断点恢复）。
该页面通过 `?` 无需额外参数，改顶部"后端地址"即可切到任意一套同版本后端。

---

## 6. 联调自检清单（全部只读，不触发真实流程）

按顺序验证，全部通过即可开始跑真实流程：

1. `GET /api/health` → `status=ok`，`llm_connected.ok=true`
2. `GET /api/deep-analysis/bootstrap` → `contract.total_steps=15`、
   `contract.total_calls=97`、`steps` 15 项、`presets` 非空、`sdk_path=/deep-analysis-sdk.js`
3. 浏览器 Console 执行 `typeof DeepAnalysisSDK.createClient === 'function'`
   （同源托管或跨域动态加载均需为 `function`）
4. `OPTIONS /api/deep-analysis/runs` → `204` 且带
   `Access-Control-Allow-Methods` / `Access-Control-Allow-Headers`（仅形态 A 需要）
5. `GET /deep-analysis-sdk.mjs` → `Content-Type: application/javascript`（ESM 引入时必需）
6. `GET /api/deep-analysis/steps` 与 `bootstrap.steps` 一致
7. `POST /api/deep-analysis/runs` 建空跑批次 → 拿到 `run_id`，
   `GET /runs/{id}` 返回 `steps[15]`、`current_step="s0"`、`total_calls=97`；
   自检完可 `DELETE /runs/{id}` 清理

> 第 1~6 步都不调用模型、不跑流程，耗时毫秒级。真实流程由你自己测试。

---

## 7. 常见问题

| 现象                    | 原因 / 处理                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------- |
| 新页面 404 `/api/...`   | 用了相对路径；跨域形态 A 必须配 `baseUrl` 为后端绝对地址                                            |
| CORS 预检失败           | 确认 `POST` 的 `Content-Type: application/json`；后端 `do_OPTIONS` 已放行该头                       |
| SSE 一直收不到事件      | Nginx `proxy_buffering off`；或误用了 `mode=json`；检查 `Accept: text/event-stream`                 |
| SSE 流不结束            | 后端已在流结束设 `close_connection=True`；若走代理，检查代理是否改写 `Connection`                   |
| ESM import 被浏览器拒绝 | `.mjs` 的 MIME 必须是 `application/javascript`，已加；不要用 `.js` 当 ESM 入口                      |
| 刷新后步骤条回到 0      | 用 `getRun` + `vm.hydrate()` 恢复，不要重新 `createRun`                                             |
| 想换 UI 但不想改后端    | 直接改新页面；后端只认 `run_id` 与步骤/产出 key，与页面样式无关                                     |
| 产出 key 能不能改       | 不能。`S5.plan_doc`、`RED.response_doc`、`BLUE.ch.*`、`ASSESS.*` 等是下游步骤上下文与结果组装的契约 |

---

## 8. 相关文件

| 文件                                  | 作用                                                |
| ------------------------------------- | --------------------------------------------------- |
| `docs/DEEP_ANALYSIS_API.md`           | 完整接口文档（字段、SSE 事件、错误码、示例）        |
| `docs/DEEP_ANALYSIS_INTEGRATION.md`   | 本文档（新前端页面联调策略）                        |
| `ui/deep-analysis-sdk.js`             | 浏览器联调 SDK（UMD，零依赖）                       |
| `ui/deep-analysis-sdk.mjs`            | SDK 的 ESM 入口                                     |
| `ui/deep-analysis-console.html`       | 新前端页面联调基线 / 参考实现                       |
| `ui/deep-analysis.html`               | 原有页面，保留不动                                  |
| `integration/deep_analysis_client.py` | Python 客户端（服务端 BFF 联调参考，非前端页面）    |
| `src/server.py`                       | 后端路由；本次仅新增 `bootstrap` 与静态 CORS / MIME |
| `src/deep_analysis.py`                | 15 步并发引擎与状态/结果组装，本次未改动            |
