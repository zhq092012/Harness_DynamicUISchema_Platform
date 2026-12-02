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

export interface AgentSchemaCommitResult {
  ok: boolean;
  data?: UISchema;
  errors: string[];
  warnings: string[];
  diagnostics: AgentSchemaCommitDiagnostics;
}

export function resolveBaselineSchema(
  lastGoodSchemaText: string,
  activeSchema: UISchema | null,
): UISchema | null {
  const trimmed = lastGoodSchemaText.trim();
  if (trimmed) {
    const structured = parseUiSchemaStructure(trimmed);
    if (structured.success) {
      return structured.data;
    }
  }
  return activeSchema ? (JSON.parse(JSON.stringify(activeSchema)) as UISchema) : null;
}

function mapDiagnostics(
  internal: SchemaRepairDiagnostics,
  baselineSources: string[],
  agentSources: string[],
): AgentSchemaCommitDiagnostics {
  return {
    baselineComponents: internal.baselineComponents,
    baselineSources,
    agentComponents: internal.agentComponents,
    agentSources,
    addedComponentIds: internal.addedComponentIds,
    removedComponentIds: internal.removedComponentIds,
    changedComponentIds: internal.changedComponentIds,
    unchangedComponentIds: [],
    preExistingErrors: internal.preExistingErrors,
    newIntroducedErrors: internal.newIntroducedErrors,
    changedComponentErrors: internal.changedComponentErrors,
    currentSchemaEmbeddedInGoal: internal.currentSchemaEmbeddedInGoal,
    toolCalls: internal.toolCalls,
    toolCallWarning: internal.toolCallWarning,
    localSchemaRepairKind: internal.repairApplied ? internal.repairStrategy : undefined,
    agentUnauthorizedComponentIds: internal.agentUnauthorizedComponentIds,
    repairApplied: internal.repairApplied,
    agentOutputAcceptedAsIs: internal.agentOutputAcceptedAsIs,
    authorizedOperations: internal.authorizedOperations,
    appliedOperations: internal.appliedOperations,
    rejectedOperations: internal.rejectedOperations,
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

  const agentSchema = parsed.data;

  if (!previous) {
    const errors = validateFullPageSemantics(agentSchema);
    const agentSources = collectBindingSources(agentSchema);
    if (errors.length > 0) {
      return {
        ok: false,
        errors,
        warnings: [],
        diagnostics: {
          ...emptyDiag(),
          agentComponents: summarizeComponents(agentSchema),
          agentSources,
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

  const baselineSources = collectBindingSources(previous);
  const agentSources = collectBindingSources(agentSchema);

  const repaired = repairAgentSchema({
    baseline: previous,
    agentSchema,
    userMessage,
    toolCalls: options?.toolCalls,
    currentSchemaEmbeddedInGoal: options?.currentSchemaEmbeddedInGoal,
  });

  const diagnostics = mapDiagnostics(repaired.diagnostics, baselineSources, agentSources);

  if (!repaired.success || !repaired.schema) {
    return {
      ok: false,
      errors: repaired.errors,
      warnings: repaired.warnings,
      diagnostics,
    };
  }

  return {
    ok: true,
    data: repaired.schema,
    errors: [],
    warnings: repaired.warnings,
    diagnostics,
  };
}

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