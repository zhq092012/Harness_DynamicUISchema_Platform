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
# 业务工作台接入

现有深度分析工作台是首个业务模板。步骤与案例由该系统的 SDK bootstrap 提供。右侧节点按产物展示 Markdown、表格、柱状图、折线图和关系图，可在同一节点发起问答。完整大屏和报告继续使用项目已有的页面与文书渲染入口。

## 步骤产物

保持原 `outputs: Record<string, string>`。在 `step_done` 事件及 `GET /api/deep-analysis/runs/{id}/result` 对应的 `stages[]` 上增加相同的 `presentations`。键与 `outputKey` 对齐。只返回结构化数据的产物也会生成节点。

```json
{
  "step_id": "review",
  "outputs": { "records": "当前批次包含一条归档记录。" },
  "presentations": {
    "records": {
      "version": 1,
      "revision": 3,
      "blocks": [
        {
          "id": "records",
          "type": "table",
          "title": "档案清单",
          "data": {
            "columns": [{ "key": "status", "label": "状态" }],
            "rows": [{ "id": "r1", "status": "已归档" }]
          }
        }
      ]
    }
  }
}
```

- `version` 是协议版本，当前为 1。`revision` 是同一批次、步骤和输出键的产物版本。上游应在产物变化时递增、持久化并在实时事件和恢复响应中返回相同值。缺少版本时按 0 读取。
- `markdown` 使用 `data.text`。`table` 使用 `data.columns` 和 `data.rows`，每行要求字符串 `id`，单元格接受字符串、数字、布尔值或空值。
- `chart` 使用 `data.kind`、`data.categories` 和 `data.series`。图表类型为 `bar` 或 `line`，每个系列提供 `name` 和与类别逐项对齐的 `values`。
- `graph` 使用 `data.nodes` 和 `data.edges`。节点包含 `id`、`label`、`type`，可附 `entityRef`。边包含 `id`、`source`、`target`、`type`，可附 `inferred` 与 `sourceRefs`。平台将推断关系标为「推断」，存在 `entityRef` 的节点可按权限查本体详情。
- 共享解析器按块校验。无效块会显示数量提示，有效块和已有 Markdown 正常显示。请使用真实的结构化工具数据构造图表或关系块。

## 登录和环境变量

### 云图本地联调

在项目根目录运行 `npm install`，然后执行以下命令：

```powershell
$env:CLOUDMAP_LOCAL_SCOPE_ID = 'archive-lab'
npm run dev:cloudmap:local
```

这条命令在本机启动浏览器页面 `http://127.0.0.1:7310/`、平台 API `127.0.0.1:7311` 和随机端口上的模拟上游。模拟服务提供登录、两步「档案核对样例」、步骤产物、节点问答和实体详情。脚本使用独立的临时批次目录，重启可以从空白状态验收。

1. 打开 `http://127.0.0.1:7310/`。先试一次错误密码，确认留在登录页并显示错误。再用模拟账号 `cloudmap`、密码 `cloudmap` 登录。兼容的旧演示账号也直接进入云图演示。7310 使用独立的演示登录会话，7104 使用正式登录配置。
2. 确认直接进入「云图 · 深度分析」，顶部显示退出入口，生成模式选择和 SDK 自检入口收起。
3. 选择「档案核对样例」，点击「新建批次」。右侧步骤页点击「下一步 · review」，完成「资料核对」。
4. 点击中间的 `records` 产物节点，也可以先点顶部已完成的「资料核对」，再点「查看节点结果」。右侧应显示「资料核对清单」、「档案状态统计」柱状图和「档案归属图谱」。点击图谱的实体还可以查看模拟本体详情。
5. 切到节点的「问答」页，发送「哪些档案已经归档？」。应显示节点答案及随回答返回的表格，顶部流程仍停在待执行的「汇总」步骤。
6. 刷新浏览器，再打开 `records` 节点，确认表格、图谱和问答记录恢复。点击退出，确认回到登录页。完成后在启动命令的终端按 `Ctrl+C`。

如果 Windows 下 `npm` 启动器报权限错误，项目依赖已安装时可用 `node --import tsx scripts/cloudmap-local.mts` 启动同一脚本。

新建「档案核对样例」批次后，点击异常列表里的「档案 A（轨迹点插值）」和「档案 B（原始 GeoJSON）」，在右侧「节点属性」查看彩色分段、区域及回放时间轴。`mapReplay.mode` 取 `points` 时提供 `segments[].points[]`，每点包含 `coordinate: [经度, 纬度]` 和 `time`。取 `geojson` 时提供线几何、线要素或要素集合，可在 `properties.times` 中为每个顶点提供毫秒值或 ISO 时间，多段线使用二维数组。全部省略时间时按顶点顺序播放。`regions` 使用 GeoJSON 要素集合，闭合多边形表示区域，线要素表示等高线。

### 现有账号密码接口兼容配置

`BUSINESS_SYSTEMS_JSON` 中的系统键固定平台的 `systemId`。将对应系统的 `login` 配置为：

```json
{
  "type": "password",
  "loginUrl": "https://cloudmap.example.com/api/auth/login",
  "businessScopeId": "<确认后的云图业务空间ID>",
  "rolePermissions": {
    "user": ["view"],
    "admin": ["view", "execute", "ask", "ontology"]
  }
}
```

平台同源登录端点接收 `{ username, password }`，按系统配置转交原系统。原系统返回 `{ token, userId, username, roles }` 后，平台使用 `userId`、角色映射和固定业务空间创建 30 分钟的平台会话。原系统 Token 不发给浏览器，也不转交给问答或本体服务。兼容方式要求该业务空间适用于获准登录的账号；最终权限以真实后端与平台共同确认的映射为准。

业务部署使用 HTTPS。HTTP 登录上游只在显式设置 `BUSINESS_LOCAL_LOGIN=1` 且平台 API 绑定 `127.0.0.1` 的非生产联调模式下开放。上述启动脚本使用模拟上游地址，不会访问云图内网服务器。切换到一次性交接码时，将 `login` 配置改为下方的 `handoff`，沿用同一业务系统键和业务工作台。

### 云图跳转到智能体 UI 平台（异常输入）

云图跳转链接形如：

```text
https://workspace.example.com/?anomalyIds=<ID1>,<ID2>,<ID3>&token=<JWT>&userId=admin&username=admin&systemId=&subjectId=&businessScopeId=&permissions=
```

平台处理顺序：

1. 页面读取跳转参数并暂存到 `sessionStorage`，在校验成功前保留地址栏参数（刷新、退出登录、重新登录均不丢失）；校验成功后才清理地址栏中的敏感参数。云图系统键由 `BUSINESS_CLOUDMAP_SYSTEM_ID` 指定，默认匹配 `cloudmap`，其次匹配名称包含「云图」的系统。
2. 在云图系统配置中设置 `tokenVerifyUrl`。平台向该 HTTPS 地址发送 POST，使用 `Authorization: Bearer <token>`。云图服务负责验证签名、有效期和令牌用途。成功返回 `{ systemId, subjectId, businessScopeId, permissions }`，凭据失效返回 401 或 403。平台从这份响应建立会话。未配置校验地址或校验失败时，访客可使用云图账号密码登录。
3. 账号密码登录优先读取云图登录响应中的 `subjectId`、`businessScopeId` 和 `permissions`。旧接口缺少这些字段时可使用 `userId` 和服务端配置的业务空间及角色映射。
4. `POST /api/business/handoff` 使用已建立的会话确认系统、身份和权限，再通过 `anomalyUrl` 获取异常详情。支持 POST 提交异常 ID 或用 `{ids}` 模板发起 GET；当云图详情接口使用跳转令牌鉴权时，在系统配置中设置 `anomalyAuth: "handoff"`。缺少详情配置时，页面展示 ID 占位。退出平台会清除页面保存的异常输入，但保留跳转参数以便重新登录云图账号后继续。

### 业务部署

本地演示默认使用既有入口。部署业务模式时，在 Express 进程设置 `BUSINESS_AUTH_REQUIRED=1`、`BUSINESS_PUBLIC_ORIGIN=https://workspace.example.com` 和单行 `BUSINESS_SYSTEMS_JSON`。按系统 ID 配置显示名、Deep Analysis 上游、服务令牌、可选问答及本体地址和登录方式。可在同一部署注册多个采用该 SDK 工作台的系统，并为每个系统配置自己的上游和案例流程。涉及不同页面布局时，在前端为该系统接入对应的业务模板。

```dotenv
BUSINESS_AUTH_REQUIRED=1
BUSINESS_PUBLIC_ORIGIN=https://workspace.example.com
BUSINESS_SYSTEMS_JSON={"cloudmap":{"label":"云图","upstream":"http://deep-analysis:18080","serviceToken":"<服务令牌>","chatUrl":"https://agent.example.com/node-questions","ontologyUrl":"https://ontology.example.com/entities/resolve","login":{"type":"oidc","issuer":"https://id.example.com","clientId":"<客户端ID>","clientSecret":"<客户端密钥>"}}}
```

OIDC 回调地址使用 `https://workspace.example.com/api/auth/cloudmap/callback`。身份提供方需要给 ID Token 提供 `sub`、`systemId`、`businessScopeId` 和 `permissions`。当前权限枚举为 `view`、`execute`、`ask`、`ontology`。进入工作台至少需要 `view`，并且令牌中的 `systemId` 必须与入口一致。

原系统只有自有登录时，将该系统的 `login` 配置换成以下形状：

```json
{
  "type": "handoff",
  "loginUrl": "https://cloudmap.example.com/platform-login",
  "redeemUrl": "https://cloudmap.example.com/api/platform-login/redeem",
  "clientSecret": "<核销接口服务密钥>"
}
```

原系统登录页接收 `redirect_uri` 和 `state`，校验回调地址后使用短时单次 `code` 和原 `state` 重定向。平台服务端携带 Bearer 密钥向核销接口 POST `{ code, state, systemId, redirectUri }`。原系统原子核销该码并确认其客户端、系统、回调及有效期，返回 `{ subjectId, systemId, businessScopeId, permissions }`。用户停用与统一退出的传播规则需要连同真实身份服务一并联调。平台当前会话在单进程内有效，重启后用户重新登录。

浏览器使用固定 HTTPS 对外域名，Cookie 为 Secure。开发联调需要通过 HTTPS 同源入口访问，不要把代理指向绕过 Express 的 SDK 服务。业务模式下旧演示的 Harness 和云图通用代理路由关闭。案例查询、批次执行、SSE 和结果恢复走业务鉴权后的同源代理。当前由平台记录的批次按系统、业务范围和用户隔离；上线前已有的上游批次不自动归入任何账号。

## 问答和本体服务

服务端根据已验证的会话注入 `Authorization: Bearer <serviceToken>` 与 `X-Business-System`、`X-Business-Scope`、`X-Business-Subject`、`X-Business-Issuer`。后三项传 URL 编码后的值，上游解码一次。上游只接受来自受信任平台且经过服务间认证的调用，并使用业务范围约束资源读取。Deep Analysis 上游需为每次新建批次返回该系统内唯一且稳定的 `run_id`。

- 问答服务接收 `{ runId, stepId, outputKey, question, revision, summary, presentation, history }`，返回 `{ answer, presentation? }`。平台先读取有权访问的步骤产物，再转发问题。历史只提供当前用户在同一节点中的近期问答。
- 本体服务接收 `{ entityRef, runId, stepId, outputKey }`，返回 `{ label, description }`。平台确认所点实体存在于指定产物的指定图谱块内，再查询本体服务。
- 批次归属和问答存放于 `BUSINESS_RUN_DATA_DIR`，默认 `data/business-runs`。Docker 现有 `/app/data` 挂载覆盖此默认路径。当前实现面向单个 Express 实例，水平扩展前需将会话和运行归属迁入共享存储。
