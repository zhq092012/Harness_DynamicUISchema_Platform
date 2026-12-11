# CloudMap Task B — Workflow 状态与候选选择

基于 Task A handoff 增加意图、蓝方、红方候选请求与用户选择。Task B 终止于红方选择，不调用风险评估或生成报告。

- 前端状态以 handoff.preparationId 为 scope；不是持久化 WorkflowRun，也不是 UI Schema。
- 阶段 INTENT_ANALYSIS → BLUE_PLAN → RED_PLAN；candidateId 是选择键。
- 上游选择变更清除下游选择；不自动选第一条。
- MCP 经服务端代理调用，失败显式报错，不 fallback Mock。

API: POST /api/cloudmap/intent → get_cloudmap_intent_candidates (scenarioId, selectedAnomalyIds)；POST /api/cloudmap/blue-plans → get_cloudmap_blue_plan_candidates (scenarioId, selectedIntentCandidateId)；POST /api/cloudmap/red-plans → get_cloudmap_red_plan_candidates (scenarioId, selectedBluePlanCandidateId)。未增加 risk assessment route。

Files: src/cloudmap/cloudMapWorkflow.ts、src/cloudmap/CloudMapWorkflowPanel.vue、server/cloudmapProxy.ts、src/cloudmap/CloudMapWorkspace.vue、tests/cloudMapWorkflow.test.ts、package.json。

边界：状态为内存态，刷新/离开后的恢复未做。必须本地执行 npm test/build 与浏览器验证；本次远程写入不能证明构建通过。
