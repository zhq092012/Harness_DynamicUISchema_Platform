import { collectBindingSources, summarizeComponents, type ComponentSummary } from "@/schema/schemaDiagnostics";
import { parseUiSchemaStructure, type ParseUiSchemaStructureResult } from "@/schema/uiSchema";
import type { UISchema } from "@/schema/uiSchema";
import type { SchemaRepairDiagnostics } from "@/schema/schemaRepairDiagnostics";
import { repairAgentSchema, validateFullPageSemantics } from "@/schema/schemaRepairEngine";

/** 与 App.vue 兼容的增量提交诊断。 */
export interface AgentSchemaCommitDiagnostics {
  baselineComponents: ComponentSummary[];
  baselineSources: string[];
  agentComponents: ComponentSummary[];
  agentSources: string[];
  addedComponentIds: string[];
  removedComponentIds: string[];
  changedComponentIds: string[];
  unchangedComponentIds: string[];
  preExistingErrors: string[];
  newIntroducedErrors: string[];
  changedComponentErrors: string[];
  currentSchemaEmbeddedInGoal?: boolean;
  toolCalls?: number;
  toolCallWarning?: string;
  localSchemaRepairKind?: string;
  agentUnauthorizedComponentIds?: string[];
  repairApplied?: boolean;
  agentOutputAcceptedAsIs?: boolean;
  authorizedOperations?: unknown[];
  appliedOperations?: unknown[];
  rejectedOperations?: string[];
}

/** Agent Schema 提交结果 */
export interface AgentSchemaCommitResult {
  ok: boolean;
  data?: UISchema;// 数据
  errors: string[];// 错误
  warnings: string[];// 警告
  diagnostics: AgentSchemaCommitDiagnostics;// 诊断
}

/** 解析基线 Schema */
export function resolveBaselineSchema(
  lastGoodSchemaText: string,
  activeSchema: UISchema | null,
): UISchema | null {
  const trimmed = lastGoodSchemaText.trim();// 去除空格
  if (trimmed) {
    const structured = parseUiSchemaStructure(trimmed);// 解析 Schema
    if (structured.success) {
      return structured.data;// 返回数据
    }
  }
  return activeSchema ? (JSON.parse(JSON.stringify(activeSchema)) as UISchema) : null;// 返回基线 Schema
}

/** 映射诊断 */
function mapDiagnostics(
  internal: SchemaRepairDiagnostics,
  baselineSources: string[],// 基线源
  agentSources: string[],// 代理源
): AgentSchemaCommitDiagnostics {
  return {
    baselineComponents: internal.baselineComponents,// 基线组件
    baselineSources,// 基线源
    agentComponents: internal.agentComponents,// 代理组件
    agentSources,// 代理源
    addedComponentIds: internal.addedComponentIds,// 添加组件 ID
    removedComponentIds: internal.removedComponentIds,// 移除组件 ID
    changedComponentIds: internal.changedComponentIds,// 改变组件 ID
    unchangedComponentIds: [],// 未改变组件 ID
    preExistingErrors: internal.preExistingErrors,
    newIntroducedErrors: internal.newIntroducedErrors,// 新引入错误
    changedComponentErrors: internal.changedComponentErrors,// 改变组件错误
    currentSchemaEmbeddedInGoal: internal.currentSchemaEmbeddedInGoal,// 当前 Schema 嵌入目标
    toolCalls: internal.toolCalls,// 工具调用
    toolCallWarning: internal.toolCallWarning,// 工具调用警告
    localSchemaRepairKind: internal.repairApplied ? internal.repairStrategy : undefined,// 本地 Schema 修复类型
    agentUnauthorizedComponentIds: internal.agentUnauthorizedComponentIds,// 代理未授权组件 ID
    repairApplied: internal.repairApplied,// 修复应用
    agentOutputAcceptedAsIs: internal.agentOutputAcceptedAsIs,// 代理输出接受为是
    authorizedOperations: internal.authorizedOperations,// 授权操作
    appliedOperations: internal.appliedOperations,// 应用操作
    rejectedOperations: internal.rejectedOperations,// 拒绝操作
  };
}

/**
 * Agent Schema 提交流程（统一经 Repair Engine）。
 */
export function commitAgentSchemaIncrementally(
  rawText: string,
  previous: UISchema | null,
  userMessage: string,
  options?: {
    currentSchemaEmbeddedInGoal?: boolean;
    toolCalls?: number;
  },
): AgentSchemaCommitResult {
  let parsed: ParseUiSchemaStructureResult;
  try {
    parsed = parseUiSchemaStructure(rawText);
  } catch {
    return {
      ok: false,
      errors: ["Agent 返回不是合法 JSON"],
      warnings: [],
      diagnostics: emptyDiag(),
    };
  }

  if (!parsed.success) {
    return { ok: false, errors: parsed.errors, warnings: [], diagnostics: emptyDiag() };
  }

  const agentSchema = parsed.data;// 代理 Schema

  if (!previous) {
    const errors = validateFullPageSemantics(agentSchema);// 验证全页语义
    const agentSources = collectBindingSources(agentSchema);// 收集绑定源
    if (errors.length > 0) {
      return {
        ok: false,
        errors,// 错误
        warnings: [],
        diagnostics: {
          ...emptyDiag(),
          agentComponents: summarizeComponents(agentSchema),// 代理组件
          agentSources,// 代理源
        },
      };
    }
    return {
      ok: true,
      data: agentSchema,
      errors: [],
      warnings: [],
      diagnostics: {
        ...emptyDiag(),
        agentComponents: summarizeComponents(agentSchema),
        agentSources,
        agentOutputAcceptedAsIs: true,
      },
    };
  }

  const baselineSources = collectBindingSources(previous);// 收集绑定源
  const agentSources = collectBindingSources(agentSchema);// 收集绑定源

  const repaired = repairAgentSchema({// 修复代理 Schema
    baseline: previous,// 基线 Schema
    agentSchema,
    userMessage,// 用户消息 
    toolCalls: options?.toolCalls,
    currentSchemaEmbeddedInGoal: options?.currentSchemaEmbeddedInGoal,// 当前 Schema 嵌入目标
  });

  const diagnostics = mapDiagnostics(repaired.diagnostics, baselineSources, agentSources);// 映射诊断

  // 判断修复是否成功
  if (!repaired.success || !repaired.schema) {
    return {
      ok: false,
      errors: repaired.errors,
      warnings: repaired.warnings,
      diagnostics,
    };
  }

  // 返回修复结果
  return {
    ok: true,
    data: repaired.schema,
    errors: [],
    warnings: repaired.warnings,
    diagnostics,
  };
}

/** 空诊断 */
function emptyDiag(): AgentSchemaCommitDiagnostics {
  return {
    baselineComponents: [],
    baselineSources: [],
    agentComponents: [],
    agentSources: [],
    addedComponentIds: [],
    removedComponentIds: [],
    changedComponentIds: [],
    unchangedComponentIds: [],
    preExistingErrors: [],
    newIntroducedErrors: [],
    changedComponentErrors: [],
  };
}