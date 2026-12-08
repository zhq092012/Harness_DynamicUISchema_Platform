/**
 * Schema Repair Engine：用户意图 → 授权 Operation → baseline 确定性修补 → 完整校验。
 */
import { listUnauthorizedAgentComponentIds } from "@/schema/schemaBarOrientationRepair";
import { diffComponentIds, summarizeComponents } from "@/schema/schemaDiagnostics";
import {
  bucketSemanticErrors,
  evaluateIncrementalSemantics,
} from "@/schema/schemaIncrementalSemantics";
import { resolveAuthorizedOperations } from "@/schema/schemaIntent";
import type { AuthorizedOperationPlan, SchemaOperationUpdate } from "@/schema/schemaOperation";
import { applySchemaOperations } from "@/schema/schemaOperationApply";
import {
  createEmptyRepairDiagnostics,
  type SchemaRepairDiagnostics,
} from "@/schema/schemaRepairDiagnostics";
import { isBarOrientationRequest, validateIncrementalEdit } from "@/schema/schemaDiff";
import { validateUILayoutSemantics } from "@/runtime/layoutValidation";
import { collectSemanticsErrorsByComponent } from "@/schema/schemaValidator";
import type { UISchema } from "@/schema/uiSchema";

/** Repair Engine 输入 */
export interface RepairAgentSchemaInput {
  /** 当前已生效 Schema */
  baseline: UISchema;
  /** Agent 返回 Schema */
  agentSchema: UISchema;
  /** 用户自然语言 */
  userMessage: string;
  /** Harness toolCalls */
  toolCalls?: number;
  /** goal 是否嵌入 currentSchema */
  currentSchemaEmbeddedInGoal?: boolean;
}

/** Repair Engine 输出 */
export interface RepairAgentSchemaResult {
  success: boolean;
  schema: UISchema | null;
  errors: string[];
  warnings: string[];
  diagnostics: SchemaRepairDiagnostics;
}

/**
 * 填充 Agent 差异。
 *
 * @param baseline - 当前已生效 Schema
 * @param agentSchema - Agent 返回 Schema
 * @param diagnostics - 诊断
 */
function fillAgentDiff(
  baseline: UISchema,
  agentSchema: UISchema,
  diagnostics: SchemaRepairDiagnostics,
): void {
  // 填充 baseline 组件摘要
  diagnostics.baselineComponents = summarizeComponents(baseline);
  // 填充 agentSchema 组件摘要
  diagnostics.agentComponents = summarizeComponents(agentSchema);
  // 获取未授权 Agent 组件 id
  diagnostics.agentUnauthorizedComponentIds = listUnauthorizedAgentComponentIds(
    baseline,
    agentSchema,
  );
  // 获取组件差异
  const idDiff = diffComponentIds(baseline, agentSchema);
  // 填充新增组件 id
  diagnostics.addedComponentIds = idDiff.added;
  // 填充删除组件 id
  diagnostics.removedComponentIds = idDiff.removed;
  // 填充修改组件 id
  diagnostics.changedComponentIds = idDiff.changed;
}

/**
 * 统一 Schema Repair Engine：识别意图 → 授权 Operation → baseline 确定性修补 → 完整校验。
 */
export function repairAgentSchema(input: RepairAgentSchemaInput): RepairAgentSchemaResult {
  const { baseline, agentSchema, userMessage, toolCalls, currentSchemaEmbeddedInGoal } = input;
  const diagnostics = createEmptyRepairDiagnostics();
  diagnostics.toolCalls = toolCalls;
  diagnostics.currentSchemaEmbeddedInGoal = currentSchemaEmbeddedInGoal;

  const plan = resolveAuthorizedOperations(userMessage, baseline);
  diagnostics.authorizedOperations = plan.operations;
  diagnostics.repairStrategy = plan.intent !== "unspecified" ? plan.intent : undefined;

  fillAgentDiff(baseline, agentSchema, diagnostics);

  if (plan.errors?.length && plan.operations.length === 0 && plan.intent !== "unspecified") {
    return {
      success: false,
      schema: null,
      errors: plan.errors,
      warnings: [],
      diagnostics,
    };
  }

  // 验证 Agent 差异
  const agentDiff = validateIncrementalEdit(baseline, agentSchema, userMessage);
  // 评估 Agent 语义
  const agentSemantics = evaluateIncrementalSemantics(baseline, agentSchema);

  // 是否有授权计划
  const hasAuthorizedPlan = plan.operations.length > 0;

  if (
    hasAuthorizedPlan &&
    !agentDiff.ok &&
    shouldRejectRepairDueToTargetTampering(agentDiff.errors, plan)
  ) {
    // 填充拒绝操作
    diagnostics.rejectedOperations.push(...agentDiff.errors);
    // 返回失败结果
    return fail(diagnostics, agentDiff.errors);
  }
  // 如果授权计划存在且 Agent 差异有效且无语义阻塞
  if (hasAuthorizedPlan && agentDiff.ok && agentSemantics.blocking.length === 0) {
    // 布局语义校验
    const layoutBlock = layoutSemanticsOrFail(agentSchema, diagnostics);
    // 如果布局语义校验失败，则返回失败结果
    if (layoutBlock) return layoutBlock;
    diagnostics.agentOutputAcceptedAsIs = true;
    const buckets = bucketSemanticErrors(agentSemantics.preExistingErrors);
    diagnostics.preExistingErrors = agentSemantics.preExistingErrors;
    diagnostics.manifestErrors = buckets.manifestErrors;
    diagnostics.datasourceErrors = buckets.datasourceErrors;
    diagnostics.actionErrors = buckets.actionErrors;
    const warnings = buildWarnings(diagnostics, userMessage, toolCalls, []);
    return {
      success: true,
      schema: agentSchema,
      errors: [],
      warnings,
      diagnostics,
    };
  }

  // 如果无授权计划
  if (!hasAuthorizedPlan) {
    // 如果 Agent 差异无效，则返回失败结果
    if (!agentDiff.ok) {
      // 填充拒绝操作
      diagnostics.rejectedOperations.push(...agentDiff.errors);
      return fail(diagnostics, agentDiff.errors);
    }
    // 如果 Agent 语义阻塞，则返回失败结果
    if (agentSemantics.blocking.length > 0) {
      applySemanticDiagnostics(diagnostics, agentSemantics);
      return fail(diagnostics, agentSemantics.blocking);
    }
    // 布局语义校验
    const layoutBlock = layoutSemanticsOrFail(agentSchema, diagnostics);
    if (layoutBlock) return layoutBlock;
    diagnostics.agentOutputAcceptedAsIs = true;
    // 返回成功结果
    return {
      success: true,
      schema: agentSchema,
      errors: [],
      warnings: buildWarnings(diagnostics, userMessage, toolCalls, []),
      diagnostics,
    };
  }

  // 应用授权操作
  const repaired = applySchemaOperations(baseline, plan.operations);
  // 填充应用操作
  diagnostics.appliedOperations = plan.operations;
  // 填充修复应用
  diagnostics.repairApplied = true;

  // 验证修复差异
  const repairedDiff = validateIncrementalEdit(baseline, repaired, userMessage);
  // 如果修复差异无效，则填充拒绝操作
  if (!repairedDiff.ok) {
    diagnostics.rejectedOperations.push(...repairedDiff.errors);
    // 返回失败结果
    return fail(diagnostics, repairedDiff.errors);
  }

  // 评估修复语义
  const repairedSemantics = evaluateIncrementalSemantics(baseline, repaired);
  // 如果修复语义阻塞，则填充拒绝操作
  if (repairedSemantics.blocking.length > 0) {
    applySemanticDiagnostics(diagnostics, repairedSemantics);
    return fail(diagnostics, repairedSemantics.blocking);
  }

  // 应用修复语义诊断
  applySemanticDiagnostics(diagnostics, repairedSemantics);

  const repairWarnings: string[] = [];
  // 如果未授权组件 id 存在，则填充拒绝操作
  if (diagnostics.agentUnauthorizedComponentIds.length > 0) {
    repairWarnings.push(
      `Agent 返回包含未授权组件：${diagnostics.agentUnauthorizedComponentIds.join(", ")}；已丢弃整页 Agent 结果，仅执行授权 Operation。`,
    );
    diagnostics.rejectedOperations.push(
      ...diagnostics.agentUnauthorizedComponentIds.map((id) => `未经授权新增组件 ${id}`),
    );
  } else if (!agentDiff.ok || agentSemantics.blocking.length > 0) {
    repairWarnings.push(
      "Agent 返回未通过增量或语义校验；已基于 baseline 执行确定性 Repair。",
    );
  }

  // 获取组件差异
  const idDiff = diffComponentIds(baseline, repaired);
  // 填充新增组件 id
  diagnostics.addedComponentIds = idDiff.added;
  // 填充删除组件 id
  diagnostics.removedComponentIds = idDiff.removed;
  // 填充修改组件 id
  diagnostics.changedComponentIds = idDiff.changed;

  // 布局语义校验
  const layoutBlock = layoutSemanticsOrFail(repaired, diagnostics);
  // 如果布局语义校验失败，则返回失败结果
  if (layoutBlock) return layoutBlock;

  // 返回成功结果
  return {
    success: true,
    schema: repaired,
    errors: [],
    warnings: buildWarnings(diagnostics, userMessage, toolCalls, repairWarnings),
    diagnostics,
  };
}

/**
 * 布局语义校验。
 * @param schema - Schema
 * @param diagnostics - 诊断
 * @returns 布局语义校验结果
 */
function layoutSemanticsOrFail(
  schema: UISchema,
  diagnostics: SchemaRepairDiagnostics,
): RepairAgentSchemaResult | null {
  // 布局语义校验
  const layoutErrors = validateUILayoutSemantics(schema);
  // 如果布局语义校验成功，则返回 null
  if (layoutErrors.length === 0) {
    return null;
  }
  return fail(diagnostics, layoutErrors);
}

/**
 * 应用语义诊断。
 * @param diagnostics - 诊断
 * @param report - 语义报告
 */
function applySemanticDiagnostics(
  diagnostics: SchemaRepairDiagnostics,
  report: ReturnType<typeof evaluateIncrementalSemantics>,
): void {
  diagnostics.newIntroducedErrors = report.newIntroducedErrors;
  diagnostics.changedComponentErrors = report.changedComponentErrors;
  diagnostics.preExistingErrors = report.preExistingErrors;
  const buckets = bucketSemanticErrors([
    ...report.blocking,
    ...report.preExistingErrors,
  ]);
  diagnostics.manifestErrors = buckets.manifestErrors;
  diagnostics.datasourceErrors = buckets.datasourceErrors;
  diagnostics.actionErrors = buckets.actionErrors;
}

/**
 * 构建警告。
 * @param diagnostics - 诊断
 * @param userMessage - 用户自然语言
 * @param toolCalls - 工具调用次数
 * @param extra - 额外警告
 * @returns 警告列表
 */
function buildWarnings(
  diagnostics: SchemaRepairDiagnostics,
  userMessage: string,
  toolCalls: number | undefined,
  extra: string[],
): string[] {
  const warnings = [...extra, ...diagnostics.repairWarnings];
  if (diagnostics.preExistingErrors.length > 0) {
    warnings.push(
      `页面仍存在 ${diagnostics.preExistingErrors.length} 条历史 Manifest 问题，本次已保存但部分组件可能无法完全运行。`,
    );
  }
  if (isBarOrientationRequest(userMessage)) {
    const calls = toolCalls ?? 0;
    if (calls < 1) {
      diagnostics.toolCallWarning =
        "本轮未调用 get_bar_chart_definition（toolCalls=0），orientation 未经过本轮工具核对。";
      warnings.push(diagnostics.toolCallWarning);
    }
  }
  diagnostics.repairWarnings = warnings;
  return warnings;
}

/**
 * 用户仅授权改 orientation 时，Agent 若改动了目标柱图 bindings 或其他 props，不得走本地修补掩盖。
 */
function shouldRejectRepairDueToTargetTampering(
  errors: string[],
  plan: AuthorizedOperationPlan,
): boolean {
  if (plan.intent !== "horizontal-bar" && plan.intent !== "vertical-bar") {
    return false;
  }
  const targetIds = new Set(
    plan.operations
      .filter((operation): operation is SchemaOperationUpdate => operation.type === "UPDATE")
      .map((operation) => operation.targetId),
  );
  return errors.some((message) => {
    const idMatch = message.match(/组件 ([\w-]+)/);
    const componentId = idMatch?.[1];
    if (!componentId || !targetIds.has(componentId)) {
      return false;
    }
    return (
      /除 orientation 外的 props/.test(message) ||
      /bindings 发生了变化/.test(message) ||
      /events 发生了变化/.test(message)
    );
  });
}

/**
 * 失败。
 * @param diagnostics - 诊断
 * @param errors - 错误列表
 * @returns 失败结果
 */
function fail(
  diagnostics: SchemaRepairDiagnostics,
  errors: string[],
): RepairAgentSchemaResult {
  return {
    success: false,
    schema: null,
    errors,
    warnings: [],
    diagnostics,
  };
}

/**
 * 无 baseline 时的全量语义校验。
 *
 * @param schema - Agent 生成页
 */
export function validateFullPageSemantics(schema: UISchema): string[] {
  const byComponent = collectSemanticsErrorsByComponent(schema);
  return [...Object.values(byComponent).flat(), ...validateUILayoutSemantics(schema)];
}

/**
 * Agent 无法产出可解析 Schema 时，仅按用户意图在 baseline 上执行授权 Operation。
 *
 * @param baseline - 当前页
 * @param userMessage - 用户自然语言
 * @param options - 诊断字段
 */
export function repairFromBaselineIntentOnly(
  baseline: UISchema,
  userMessage: string,
  options?: { toolCalls?: number; currentSchemaEmbeddedInGoal?: boolean },
): RepairAgentSchemaResult {
  // 创建空诊断
  const diagnostics = createEmptyRepairDiagnostics();
  // 填充工具调用次数
  diagnostics.toolCalls = options?.toolCalls;
  diagnostics.currentSchemaEmbeddedInGoal = options?.currentSchemaEmbeddedInGoal;
  // 填充 baseline 组件摘要
  diagnostics.baselineComponents = summarizeComponents(baseline);

  // 解析授权操作计划
  const plan = resolveAuthorizedOperations(userMessage, baseline);
  // 填充授权操作
  diagnostics.authorizedOperations = plan.operations;
  diagnostics.repairStrategy = plan.intent !== "unspecified" ? plan.intent : undefined;

  if (plan.errors?.length || plan.operations.length === 0) {
    return {
      success: false,
      schema: null,
      errors: plan.errors ?? ["无法从用户描述解析可执行的增量操作"],
      warnings: [],
      diagnostics,
    };
  }

  // 应用授权操作
  const repaired = applySchemaOperations(baseline, plan.operations);
  // 填充应用操作
  diagnostics.appliedOperations = plan.operations;
  // 填充修复应用
  diagnostics.repairApplied = true;

  // 验证修复差异 
  const diff = validateIncrementalEdit(baseline, repaired, userMessage);
  // 如果修复差异无效，则返回失败结果
  if (!diff.ok) {
    return fail(diagnostics, diff.errors);
  }

  // 评估修复语义
  const semantics = evaluateIncrementalSemantics(baseline, repaired);
  // 如果修复语义阻塞，则返回失败结果
  if (semantics.blocking.length > 0) {
    applySemanticDiagnostics(diagnostics, semantics);
    return fail(diagnostics, semantics.blocking);
  }
  // 应用修复语义诊断
  applySemanticDiagnostics(diagnostics, semantics);

  // 构建警告
  const warnings = [
    "Agent 返回无法解析为 UI Schema，已仅根据用户明确意图在 baseline 上执行确定性 Repair。",
    ...buildWarnings(diagnostics, userMessage, options?.toolCalls, []),
  ];

  return {
    success: true,
    schema: repaired,
    errors: [],
    warnings,
    diagnostics,
  };
}