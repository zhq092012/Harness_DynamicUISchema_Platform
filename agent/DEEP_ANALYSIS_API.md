# 深度分析 · 接口文档（新前端页面联调契约）

配套策略文档：`docs/DEEP_ANALYSIS_INTEGRATION.md`
浏览器 SDK：`/deep-analysis-sdk.js`（UMD）、`/deep-analysis-sdk.mjs`（ESM）
参考页面：`/deep-analysis-console.html`

- Base URL：`http://192.168.52.57:18080`，API 前缀 `/api/deep-analysis`
- 编码：`application/json; charset=utf-8`；流式：`text/event-stream; charset=utf-8`
- CORS：全部响应带 `Access-Control-Allow-Origin: *`；
  `OPTIONS` 返回 `204` + `Allow-Methods: GET, POST, PUT, DELETE, OPTIONS` +
  `Allow-Headers: Content-Type, Accept, Authorization, X-Requested-With`
- 无鉴权；对外暴露由网关统一加
- 规模：15 步 / 32 波次 / 97 次 agent 调用

---

## 1. 接口总览

### 1.1 元数据 / 握手

| Method | Path                                | 说明                                                              |
| ------ | ----------------------------------- | ----------------------------------------------------------------- |
| GET    | `/api/health`                       | 服务与模型连通性                                                  |
| GET    | `/api/deep-analysis/bootstrap`      | **联调握手**：一次返回 health / presets / steps / runs / contract |
| GET    | `/api/deep-analysis/presets`        | 预设案例列表                                                      |
| GET    | `/api/deep-analysis/preset?id=<id>` | 取预设异常（含 `case_name`、`anomalies`），缺省取第一个           |
| GET    | `/api/deep-analysis/steps`          | 15 步静态定义                                                     |
| GET    | `/api/deep-analysis/runs`           | 历史批次列表（最近 30 条）                                        |

### 1.2 批次

| Method | Path                                           | 说明                                           |
| ------ | ---------------------------------------------- | ---------------------------------------------- |
| POST   | `/api/deep-analysis/runs`                      | 创建批次 `{anomalies, case_name}` → run_status |
| GET    | `/api/deep-analysis/runs/{id}`                 | 批次状态（步骤状态、进度、output_keys）        |
| DELETE | `/api/deep-analysis/runs/{id}`                 | 删除批次及调用记录                             |
| GET    | `/api/deep-analysis/runs/{id}/result`          | 全量结果（含 deliverables）                    |
| GET    | `/api/deep-analysis/runs/{id}/outputs?prefix=` | 按 key 前缀取产出                              |

### 1.3 执行

| Method | Path                                                 | 模式 | 说明                                 |
| ------ | ---------------------------------------------------- | ---- | ------------------------------------ |
| POST   | `/api/deep-analysis/runs/{id}/steps/{step_id}/run`   | 手动 | 执行单个步骤                         |
| POST   | `/api/deep-analysis/runs/{id}/steps/{step_id}/retry` | 手动 | 重试该步失败/缺失 key                |
| POST   | `/api/deep-analysis/runs/{id}/run-all`               | 自动 | 按顺序跑完全部未完成步骤             |
| POST   | `/api/deep-analysis/runs/{id}/cancel`                | 自动 | 请求当前步骤结束后停止               |
| POST   | `/api/deep-analysis/auto`                            | 自动 | 一步到位：创建批次 + 跑完全流程      |
| POST   | `/api/deep-analysis/run`                             | 兼容 | 旧全量串行流程（保留，新页面不要用） |

### 1.4 静态资源（联调用）

| Path                          | Content-Type                            | 说明                            |
| ----------------------------- | --------------------------------------- | ------------------------------- |
| `/deep-analysis-sdk.js`       | `application/javascript; charset=utf-8` | UMD SDK，全局 `DeepAnalysisSDK` |
| `/deep-analysis-sdk.mjs`      | `application/javascript; charset=utf-8` | ESM 入口                        |
| `/deep-analysis-console.html` | `text/html; charset=utf-8`              | 新前端联调基线页面              |
| `/deep-analysis.html`         | `text/html; charset=utf-8`              | 原有页面                        |

---

## 2. 通用请求参数

执行类接口（`run` / `retry` / `run-all` / `auto`）支持 query 或 body，query 优先被读取的位置见实现：

| 参数              | 位置                   | 默认                              | 说明                                        |
| ----------------- | ---------------------- | --------------------------------- | ------------------------------------------- |
| `mode`            | query 或 body          | `sse`                             | `sse` 流式事件；`json` 同步阻塞返回结果对象 |
| `concurrency`     | query 或 body          | `6`（`BUILDER_DEEP_CONCURRENCY`） | 单步内线程池最大并发，建议 1~12             |
| `force`           | query 或 body          | `false`                           | `true` 忽略已有产出全部重跑；默认断点续跑   |
| `stop_on_partial` | body（run-all / auto） | `true`                            | 补跑后仍失败时停止后续步骤                  |
| `retry_partial`   | body（run-all / auto） | `true`                            | 某步 `partial` 时自动补跑一次缺失 key       |

`auto` 额外必填 body 字段：`anomalies`（非空数组）、可选 `case_name`。

请求头建议：

```
Content-Type: application/json
Accept: text/event-stream        # SSE 模式
```

---

## 3. 响应结构

### 3.1 `GET /bootstrap`

```json
{
  "service": "agent-platform",
  "api_prefix": "/api/deep-analysis",
  "sdk_path": "/deep-analysis-sdk.js",
  "reference_page": "/deep-analysis-console.html",
  "health": {
    "status": "ok",
    "provider": "vllm",
    "model": "qwen3-14b",
    "llm_connected": { "ok": true, "models": ["qwen3-14b"] }
  },
  "presets": [
    {
      "id": "epic_roar",
      "case_name": "史诗怒吼 EPIC ROAR（演习虚构）…",
      "count": 12
    }
  ],
  "steps": [
    /* 同 GET /steps，见 3.3 */
  ],
  "runs": [
    {
      "run_id": "dar_xxx",
      "case_name": "…",
      "status": "running",
      "current_step": "s2",
      "done_calls": 14,
      "total_calls": 97,
      "created_at": "…",
      "updated_at": "…"
    }
  ],
  "contract": {
    "total_steps": 15,
    "total_calls": 97,
    "step_ids": [
      "s0",
      "s1",
      "s2",
      "s3a",
      "s3b",
      "s3c",
      "s4",
      "s5_role",
      "blue_chapters",
      "s5_check",
      "red_role",
      "red_chapters",
      "red_check",
      "assess",
      "total"
    ],
    "modes": ["auto", "manual"],
    "protocols": ["sse", "json"],
    "sse_events": [
      "auto_start",
      "step_start",
      "wave_start",
      "call_start",
      "call_retry",
      "call_done",
      "synth",
      "step_done",
      "auto_cancel",
      "run_all_done",
      "step_error"
    ],
    "deliverables": ["blue_plan", "red_plan", "assessment"],
    "step_status": ["pending", "partial", "done"],
    "run_status": ["running", "done", "cancelled", "partial"]
  }
}
```

### 3.2 `POST /runs`（也用于 `GET /runs/{id}`）

```json
{
  "run_id": "dar_6cf54eafccc9",
  "case_name": "史诗怒吼",
  "anomalies": [
    {
      "id": "AN-001",
      "source": "IMINT/卫星",
      "time": "D-1",
      "object": "迪戈加西亚方向",
      "desc": "…"
    }
  ],
  "status": "running",
  "current_step": "s0",
  "last_step": "",
  "created_at": "2026-12-18T11:00:00",
  "updated_at": "2026-12-18T11:00:00",
  "total_steps": 15,
  "done_steps": 0,
  "total_calls": 97,
  "done_calls": 0,
  "steps": [
    {
      "step_id": "s0",
      "name": "S0 异常输入",
      "note": "…",
      "calls": 2,
      "waves": 2,
      "parallel": 1,
      "status": "pending"
    }
  ],
  "output_keys": []
}
```

`steps[].status`：`pending | partial | done`（`partial` 表示该步部分 key 已完成）。
`current_step` 为第一个非 `done` 步骤；全部完成时为空串且 `status="done"`。

### 3.3 `GET /steps`（15 步静态定义）

单步对象：

```json
{
  "step_id": "s1",
  "name": "S1 目标判性",
  "note": "…",
  "stage": "S1",
  "calls": 7,
  "waves": 4,
  "parallel": 4,
  "requires": ["S0.snapshot"],
  "outputs": ["S1.rol_air", "S1.characterize", "…"],
  "wave_list": [
    {
      "wave": 1,
      "tasks": [{ "code": "ROL-01", "key": "S1.rol_air", "requires": [] }]
    }
  ]
}
```

`wave_list` 描述波次栅栏：同波次内并发，波次之间顺序等待。

| #   | step_id         | 名称              | 调用 | 波次 | 最大并发 | 依赖 requires                                                        |
| --- | --------------- | ----------------- | ---- | ---- | -------- | -------------------------------------------------------------------- |
| 1   | `s0`            | S0 异常输入       | 2    | 2    | 1        | —                                                                    |
| 2   | `s1`            | S1 目标判性       | 7    | 4    | 4        | S0.snapshot                                                          |
| 3   | `s2`            | S2 通道分析       | 5    | 4    | 2        | S0.snapshot、S1.characterize、S1.rol_air                             |
| 4   | `s3a`           | S3① 意图推断      | 3    | 3    | 1        | S1.characterize、S2.corridor、S2.validate                            |
| 5   | `s3b`           | S3② 弹目分析      | 4    | 3    | 2        | S1.rol_ground、S1.rol_rocket、S3a.intent                             |
| 6   | `s3c`           | S3③ 保障分析      | 6    | 4    | 3        | S1.rol_air、S1.rol_ew、S2.rol_sea、S3b.weapon_target                 |
| 7   | `s4`            | S4 意图汇聚       | 3    | 3    | 1        | S3a.intent、S3b.weapon_target、S3c.support                           |
| 8   | `s5_role`       | S5 蓝方参谋章节   | 1    | 1    | 1        | S4.aggregate、S4.validate                                            |
| 9   | `blue_chapters` | 蓝方方案·逐章成文 | 27   | 1    | 27       | S5.rol_chapter、S4.aggregate、S4.validate（+合成 S5.plan_doc）       |
| 10  | `s5_check`      | S5 校验与重建     | 3    | 2    | 2        | S5.plan_doc、S0.snapshot                                             |
| 11  | `red_role`      | 红方·参谋判断     | 4    | 1    | 4        | S5.plan_doc、S4.aggregate、S5.rebuild                                |
| 12  | `red_chapters`  | 红方方案·逐章成文 | 27   | 1    | 27       | 上列 3 项 + 红方 4 参谋（+合成 RED.response_doc）                    |
| 13  | `red_check`     | 红方·校验         | 2    | 1    | 2        | RED.response_doc                                                     |
| 14  | `assess`        | 综合评估          | 2    | 1    | 2        | S5.rebuild、S0.snapshot、RED.response_doc、S4.validate、RED.validate |
| 15  | `total`         | 总结果            | 1    | 1    | 1        | 各阶段汇总 key                                                       |

合计 97 次调用。完整 `requires` / `outputs` 以 `GET /steps` 实际返回为准。

### 3.4 步骤执行结果（`.../steps/{id}/run?mode=json`，SSE 的 `step_done` 同构）

```json
{
  "step_id": "s1",
  "name": "S1 目标判性",
  "status": "done",
  "outputs": { "S1.rol_air": "…", "S1.characterize": "…" },
  "failed": [],
  "missing": [],
  "calls": [
    {
      "code": "ROL-01",
      "key": "S1.rol_air",
      "status": "done",
      "elapsed": 9.8,
      "attempts": 1,
      "model_calls": 1,
      "answer": "…"
    }
  ],
  "elapsed": 70.0,
  "next_step": "s2",
  "progress": 0.0928
}
```

`status`：`done | partial | error`。`partial` 时 `failed` 列出 `{key, error}`，调 `retry` 只补跑这些 key。

### 3.5 `run-all` / `auto` 汇总（`run_all_done` 事件、`?mode=json` 返回值）

```json
{
  "run_id": "dar_6cf54eafccc9",
  "status": "done",
  "stopped_at": "",
  "reason": "",
  "done_steps": 15,
  "total_steps": 15,
  "done_calls": 97,
  "total_calls": 97,
  "elapsed": 1280.5,
  "steps": [{ "step_id": "s0", "status": "done" }]
}
```

`status`：`done | cancelled | partial`。`auto?mode=json` 额外包一层：
`{ "run_id": "...", "summary": {/* 上表 */}, "result": {/* 见 3.6 */} }`

### 3.6 `GET /runs/{id}/result`

```json
{
  "run_id": "dar_xxx",
  "case": "史诗怒吼",
  "generated_at": "2026-12-18T11:00:00",
  "calls_ok": 97,
  "calls_total": 97,
  "anomalies": [
    { "id": "AN-001", "source": "…", "time": "…", "object": "…", "desc": "…" }
  ],
  "stages": [
    {
      "stage": "S0 异常输入",
      "step_id": "s0",
      "note": "…",
      "outputs": { "S0.snapshot": "…", "S0.validate": "…" }
    }
  ],
  "calls": [
    {
      "stage": "s0",
      "wave": 1,
      "code": "EXE-01",
      "key": "S0.snapshot",
      "status": "done",
      "error": "",
      "elapsed": 12.3,
      "attempts": 1,
      "model_calls": 1,
      "answer": "…"
    }
  ],
  "deliverables": {
    "blue_plan": "## 第 0 章 · …（蓝方方案，27 章拼接）",
    "red_plan": "## 第 0 章 · …（红方应对方案，27 章拼接）",
    "assessment": {
      "consistency": "（门槛与一致性校验）",
      "adversary": "（红蓝对抗推演）",
      "summary": "（总结果 · 链路调度汇总）"
    }
  }
}
```

### 3.7 `GET /runs/{id}/outputs?prefix=`

```json
{
  "run_id": "dar_xxx",
  "prefix": "BLUE.ch.",
  "count": 27,
  "outputs": { "BLUE.ch.0": "…", "BLUE.ch.1": "…" }
}
```

### 3.8 产出 key 契约（不可改名）

| 类别         | key                                                                                                                                                 | 说明                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 章节         | `BLUE.ch.<no>` / `RED.ch.<no>`                                                                                                                      | `<no>` 为 `0`~`18` 或 `A`~`H`（19 正文章 + 8 附录）    |
| 合成文书     | `S5.plan_doc` / `RED.response_doc`                                                                                                                  | 由章节拼接，驱动 `deliverables.blue_plan` / `red_plan` |
| 关键中间产出 | `S0.snapshot`、`S1.characterize`、`S2.corridor`、`S3a.intent`、`S3b.weapon_target`、`S3c.support`、`S4.aggregate`、`S5.rebuild`、`TOTAL.summary` 等 | 下游步骤上下文依赖                                     |
| 评估         | `ASSESS.consistency`、`ASSESS.adversary`、`TOTAL.summary`                                                                                           | 组成 `deliverables.assessment`                         |

完整清单见 `GET /steps` 的 `outputs`。**key 名是后端引擎与结果组装的契约，新页面只能读取、不能重命名。**

---

## 4. SSE 事件协议

帧格式：`data: {JSON}\n\n`（无 `event:` / `id:` 行）。
公共字段：`type`、`seq`、`progress`（已完成调用 / 97）。

| type           | 触发时机                    | 主要字段                                                                                                                                  |
| -------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `auto_start`   | 自动模式开始                | `run_id`、`case_name`、`steps_total`、`steps_done`、`calls_total`、`done_calls`、`concurrency`                                            |
| `step_start`   | 某步开始                    | `step_id`、`name`、`note`、`stage`、`calls`、`waves`、`parallel`、`next_step`                                                             |
| `wave_start`   | 某波次开始                  | `step_id`、`wave`、`keys`（本波次并发 key）、`parallel`                                                                                   |
| `call_start`   | 单次 agent 调用开始         | `step_id`、`wave`、`parallel`、`rank`、`code`、`key`、`stage`、`goal`                                                                     |
| `call_retry`   | 可重试错误退避              | `step_id`、`wave`、`code`、`key`、`attempt`、`next_in`、`error`                                                                           |
| `call_done`    | 单次调用结束                | `step_id`、`wave`、`parallel`、`code`、`key`、`status`（done/error）、`error`、`elapsed`、`answer`、`attempts`、`model_calls`、`progress` |
| `synth`        | 27 章拼接合成（非模型调用） | `step_id`、`key`（`S5.plan_doc` / `RED.response_doc`）、`chars`                                                                           |
| `step_done`    | 某步结束                    | `step_id`、`name`、`status`、`outputs`（key→正文）、`failed`、`missing`、`elapsed`、`calls`、`next_step`、`progress`                      |
| `auto_cancel`  | 自动模式收到取消请求        | `run_id`、`step_id`                                                                                                                       |
| `run_all_done` | 自动模式结束                | 同 3.5 汇总字段                                                                                                                           |
| `step_error`   | 步骤/批次级错误             | `step_id`、`error`                                                                                                                        |

消费约定：

- 手动模式每次请求以 `step_done` 为结束标志
- 自动模式以 `run_all_done` 为结束标志；`auto` 接口从 `auto_start.run_id` 取批次 id
- 业务错误以 `step_error` 事件返回，**不改 HTTP 状态码**（响应头已是 200）
- 响应头带 `X-Accel-Buffering: no`；流结束后服务端关闭连接（`close_connection = True`）

最小消费代码（不使用 SDK 时）：

```js
const resp = await fetch(`${baseUrl}/api/deep-analysis/runs/${runId}/run-all`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
  body: JSON.stringify({ concurrency: 6 }),
});
const reader = resp.body.getReader(),
  dec = new TextDecoder();
let buf = "";
while (true) {
  const { value, done } = await reader.read();
  if (done) break;
  buf += dec.decode(value, { stream: true });
  let i;
  while ((i = buf.indexOf("\n\n")) >= 0) {
    const frame = buf.slice(0, i);
    buf = buf.slice(i + 2);
    const line = frame.split("\n").find((l) => l.startsWith("data: "));
    if (line) handleEvent(JSON.parse(line.slice(6)));
  }
}
```

推荐直接用 `/deep-analysis-sdk.js` 的 `stream()` / `createViewModel()`，不必重复实现分帧与状态归约。

---

## 5. 错误码

| 状态码 | 场景                                    | body                                      |
| ------ | --------------------------------------- | ----------------------------------------- |
| 400    | `anomalies` 非空数组校验失败            | `{ "error": "anomalies 必须是非空数组" }` |
| 404    | run_id / step_id 不存在、未知 endpoint  | `{ "error": "..." }`                      |
| 409    | 手动执行某步时 `requires` 依赖 key 缺失 | `{ "error": "…缺失 key…" }`               |
| 500    | 服务端异常                              | `{ "error": "...：..." }`                 |
| 204    | `OPTIONS` 预检（无 body）               | —                                         |

SSE 模式下错误改为 `step_error` 事件，HTTP 状态保持 200。

---

## 6. 断点续跑 / 取消 / 重试语义

- 每次调用完成即写 `deep_analysis_calls`（`run_id, key` 唯一）；重跑时已 `done` 且有正文的 key 自动跳过
- `cancel` 在**步骤边界**生效：当前步骤跑完并落库后停止，`status="cancelled"`，
  `stopped_at` 为下一待执行步骤，已完成产出保留
- 自动模式某步 `partial/error`：先自动补跑一次缺失 key（`retry_partial=true`）；
  仍失败则停在当前步，`status="partial"`、`reason` 含失败 key
- 再次 `run-all`、或手动 `retry`、或 `runStep` 均可从断点继续
- 手动模式执行某步前校验 `requires`，缺失返回 409

---

## 7. curl 速查

```bash
BASE=http://127.0.0.1:18080

# 握手自检（只读）
curl -s $BASE/api/deep-analysis/bootstrap | python -m json.tool

# 取预设
curl -s "$BASE/api/deep-analysis/preset?id=epic_roar" -o preset.json

# 建批次（从 preset.json 提取 anomalies 后 POST）
curl -s -X POST $BASE/api/deep-analysis/runs \
  -H 'Content-Type: application/json' \
  -d '{"anomalies":[{"id":"AN-001","source":"测试","time":"D-1","object":"目标","desc":"联调样例"}],"case_name":"联调自检"}'

# 手动下一步（同步 json）
curl -s -X POST "$BASE/api/deep-analysis/runs/<run_id>/steps/s0/run?mode=json"

# 自动全流程（SSE 流式，注意长连接）
curl -N -X POST "$BASE/api/deep-analysis/runs/<run_id>/run-all" \
  -H 'Content-Type: application/json' -H 'Accept: text/event-stream' \
  -d '{"concurrency":6}'

# 取结果
curl -s "$BASE/api/deep-analysis/runs/<run_id>/result" | python -m json.tool

# CORS 预检
curl -i -X OPTIONS "$BASE/api/deep-analysis/runs" \
  -H 'Origin: http://192.168.52.43:7108' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: content-type'
```

---

## 8. SDK 方法 ↔ 接口对照

| SDK 方法                                                     | 接口                                                   |
| ------------------------------------------------------------ | ------------------------------------------------------ | ------------------ |
| `health()`                                                   | `GET /api/health`                                      |
| `bootstrap()`                                                | `GET /api/deep-analysis/bootstrap`                     |
| `presets()` / `preset(id)`                                   | `GET /presets` / `/preset?id=`                         |
| `steps()`                                                    | `GET /steps`                                           |
| `runs()` / `getRun(id)` / `deleteRun(id)`                    | `GET /runs` / `GET                                     | DELETE /runs/{id}` |
| `createRun(anomalies, caseName)` / `createRunFromPreset(id)` | `POST /runs`（后者先取 preset）                        |
| `getResult(id)` / `getOutputs(id, prefix)`                   | `GET /runs/{id}/result` / `/outputs`                   |
| `runStep(id, stepId, opts)`                                  | `POST /runs/{id}/steps/{stepId}/run`                   |
| `retryStep(id, stepId, opts)`                                | `POST /runs/{id}/steps/{stepId}/retry`                 |
| `runAll(id, opts)`                                           | `POST /runs/{id}/run-all`                              |
| `cancel(id)`                                                 | `POST /runs/{id}/cancel`                               |
| `auto(anomalies, caseName, opts)`                            | `POST /api/deep-analysis/auto`                         |
| `nextStep(id, opts)`                                         | `GET /runs/{id}` + 单步 `run`（自动找 `current_step`） |
| `driveManual(id, opts)`                                      | 循环 `nextStep`                                        |
| `autoFull(anomalies, caseName, opts)`                        | `createRun` + `runAll` + `getResult`                   |
| `pollStatus(id, ms, onTick, shouldStop)`                     | 轮询 `GET /runs/{id}`（SSE 兜底）                      |
| `stream(method, url, opts)`                                  | 通用 SSE 分帧与事件回调                                |
| `createViewModel(opts)`                                      | 纯前端：把事件归约为 `state`，`subscribe(fn)` 订阅     |
