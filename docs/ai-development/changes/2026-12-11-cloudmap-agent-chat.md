# 云图 Harness Agent 接入

## 需求概述

云图模式改为使用服务端配置的 `CLOUDMAP_HARNESS_AGENT_ID` 创建独立会话。聊天只发送用户问题和用户选中的上一轮原文，不走 UI Schema 或报告解析。回答按事件列表、Markdown 和完整 item 展示，写到一半的 item 丢弃。问答步骤画在现有风格的流程图上。只有回答里的经纬度才上地图。

## 文件变更清单

| 文件路径 | 变更类型 | 修改内容 |
| --- | --- | --- |
| server/harnessUpstream.ts | 修改 | 读取云图 Agent 配置 |
| server/cloudmapConversationBinding.ts | 新增 | 记住本进程创建会话时提交的 agent id |
| server/cloudmapChatGoal.ts | 新增 | 会话种类、goal 和引用归属 |
| server/agentProxy.ts | 修改 | 创建会话按种类选 Agent；云图聊天提前返回 |
| .env.example | 修改 | 增加脱敏的云图 Agent 配置 |
| src/agent/types.ts | 修改 | 云图聊天请求类型 |
| src/agent/httpAgentAdapter.ts | 修改 | 创建会话传 sessionKind |
| src/App.vue | 修改 | 云图显示左侧问答，不挂载右侧栏 |
| src/cloudmap/cloudMapAgentClient.ts | 新增 | 浏览器云图聊天 |
| src/cloudmap/cloudMapAgentSession.ts | 新增 | 轮次、草稿和引用 |
| src/cloudmap/cloudMapTurnAdapter.ts | 新增 | 事件、item、截断和坐标 |
| src/cloudmap/cloudMapChatGraph.ts | 新增 | 六步问答节点 |
| src/cloudmap/CloudMapAgentPane.vue | 新增 | 左侧问答和选择 |
| src/cloudmap/CloudMapChatBoard.vue | 新增 | 流程图和坐标地图 |
| src/cloudmap/CloudMapWorkspace.vue | 修改 | 挂上问答流程图 |
| tests/cloudMapAgentChat.test.ts | 新增 | 路由、引用、适配 |
| package.json | 修改 | 纳入新测试 |

## Agent 路由

浏览器新建会话只传 `sessionKind`。`cloudmap` 时服务端读取 `CLOUDMAP_HARNESS_AGENT_ID`，否则读取 `HARNESS_AGENT_ID`，再 `POST /api/conversations`，请求体仍是 `{ agent_id, title }`。请求里若带 `agentId` 或 `agent_id`，返回 400。

聊天时若 `generationMode` 为 `cloudmap`，先读会话详情。详情有 `agent_id` 就用它，否则用本进程创建时记下的 id。与云图配置不一致则 409。然后只发送 goal，不调用 `composeHarnessGoal`，也不做 Schema 或报告解析。

## 上下文

goal 分为「用户问题」和「用户选中的上一轮内容」。引用正文必须出现在当前会话的助手消息中。消息自带 id 时，`sourceTurnId` 必须等于该 id。失败时输入框和引用保留，不自动重发。

## 展示

`adaptCloudMapAnswer` 识别编号事件、Markdown 和 `--- item ---`。没有 `pruned:` 行的 item 视为截断并舍弃。空的风险等级和推荐标记保留为空。`readCoordinatePairs` 只收集成对的纬度经度。

## 测试记录

| 检查项目 | 执行结果 | 说明 |
| --- | --- | --- |
| npm test | 通过 | 296 项，0 失败 |
| vue-tsc | 通过 | `npx vue-tsc -b` |
| npm run build | 通过 | vue-tsc -b 且 vite build 完成 |

尚未用真实 Harness 创建 `agent_0a5bab5a51f0` 会话，因此上游是否总是回传 `agent_id` 仍未在线验证。详情没有 `agent_id` 时，只能依赖本进程内存中的创建记录，进程重启后旧会话会被拒绝。
