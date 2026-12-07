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

/** Repair Engine 输入。 */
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

/** Repair Engine 输出。 */
export interface RepairAgentSchemaResult {
  success: boolean;
  schema: UISchema | null;
  errors: string[];
  warnings: string[];
  diagnostics: SchemaRepairDiagnostics;
}

function fillAgentDiff(
  baseline: UISchema,
  agentSchema: UISchema,
  diagnostics: SchemaRepairDiagnostics,
): void {
  diagnostics.baselineComponents = summarizeComponents(baseline);
  diagnostics.agentComponents = summarizeComponents(agentSchema);
  diagnostics.agentUnauthorizedComponentIds = listUnauthorizedAgentComponentIds(
    baseline,
    agentSchema,
  );
  const idDiff = diffComponentIds(baseline, agentSchema);
  diagnostics.addedComponentIds = idDiff.added;
  diagnostics.removedComponentIds = idDiff.removed;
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

  const agentDiff = validateIncrementalEdit(baseline, agentSchema, userMessage);
  const agentSemantics = evaluateIncrementalSemantics(baseline, agentSchema);

  const hasAuthorizedPlan = plan.operations.length > 0;

  if (
    hasAuthorizedPlan &&
    !agentDiff.ok &&
    shouldRejectRepairDueToTargetTampering(agentDiff.errors, plan)
  ) {
    diagnostics.rejectedOperations.push(...agentDiff.errors);
    return fail(diagnostics, agentDiff.errors);
  }

  if (hasAuthorizedPlan && agentDiff.ok && agentSemantics.blocking.length === 0) {
    const layoutBlock = layoutSemanticsOrFail(agentSchema, diagnostics);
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

  if (!hasAuthorizedPlan) {
    if (!agentDiff.ok) {
      diagnostics.rejectedOperations.push(...agentDiff.errors);
      return fail(diagnostics, agentDiff.errors);
    }
    if (agentSemantics.blocking.length > 0) {
      applySemanticDiagnostics(diagnostics, agentSemantics);
      return fail(diagnostics, agentSemantics.blocking);
    }
    const layoutBlock = layoutSemanticsOrFail(agentSchema, diagnostics);
    if (layoutBlock) return layoutBlock;
    diagnostics.agentOutputAcceptedAsIs = true;
    return {
      success: true,
      schema: agentSchema,
      errors: [],
      warnings: buildWarnings(diagnostics, userMessage, toolCalls, []),
      diagnostics,
    };
  }

  const repaired = applySchemaOperations(baseline, plan.operations);
  diagnostics.appliedOperations = plan.operations;
  diagnostics.repairApplied = true;

  const repairedDiff = validateIncrementalEdit(baseline, repaired, userMessage);
  if (!repairedDiff.ok) {
    diagnostics.rejectedOperations.push(...repairedDiff.errors);
    return fail(diagnostics, repairedDiff.errors);
  }

  const repairedSemantics = evaluateIncrementalSemantics(baseline, repaired);
  if (repairedSemantics.blocking.length > 0) {
    applySemanticDiagnostics(diagnostics, repairedSemantics);
    return fail(diagnostics, repairedSemantics.blocking);
  }

  applySemanticDiagnostics(diagnostics, repairedSemantics);

  const repairWarnings: string[] = [];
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

  const idDiff = diffComponentIds(baseline, repaired);
  diagnostics.addedComponentIds = idDiff.added;
  diagnostics.removedComponentIds = idDiff.removed;
  diagnostics.changedComponentIds = idDiff.changed;

  const layoutBlock = layoutSemanticsOrFail(repaired, diagnostics);
  if (layoutBlock) return layoutBlock;

  return {
    success: true,
    schema: repaired,
    errors: [],
    warnings: buildWarnings(diagnostics, userMessage, toolCalls, repairWarnings),
    diagnostics,
  };
}

function layoutSemanticsOrFail(
  schema: UISchema,
  diagnostics: SchemaRepairDiagnostics,
): RepairAgentSchemaResult | null {
  const layoutErrors = validateUILayoutSemantics(schema);
  if (layoutErrors.length === 0) {
    return null;
  }
  return fail(diagnostics, layoutErrors);
}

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
  const diagnostics = createEmptyRepairDiagnostics();
  diagnostics.toolCalls = options?.toolCalls;
  diagnostics.currentSchemaEmbeddedInGoal = options?.currentSchemaEmbeddedInGoal;
  diagnostics.baselineComponents = summarizeComponents(baseline);

  const plan = resolveAuthorizedOperations(userMessage, baseline);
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

  const repaired = applySchemaOperations(baseline, plan.operations);
  diagnostics.appliedOperations = plan.operations;
  diagnostics.repairApplied = true;

  const diff = validateIncrementalEdit(baseline, repaired, userMessage);
  if (!diff.ok) {
    return fail(diagnostics, diff.errors);
  }

  const semantics = evaluateIncrementalSemantics(baseline, repaired);
  if (semantics.blocking.length > 0) {
    applySemanticDiagnostics(diagnostics, semantics);
    return fail(diagnostics, semantics.blocking);
  }
  applySemanticDiagnostics(diagnostics, semantics);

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