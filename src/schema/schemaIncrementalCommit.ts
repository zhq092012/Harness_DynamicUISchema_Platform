import { validateIncrementalEdit } from "@/schema/schemaDiff";
import { tryAgentLocalStructuralRepair } from "@/schema/schemaAgentLocalRepair";
import {
  collectBindingSources,
  diffComponentIds,
  summarizeComponents,
  type ComponentSummary,
} from "@/schema/schemaDiagnostics";
import { collectSemanticsErrorsByComponent } from "@/schema/schemaValidator";
import type { UISchema } from "@/schema/uiSchema";
import { parseUiSchemaStructure, type ParseUiSchemaStructureResult } from "@/schema/uiSchema";

/** Agent 增量提交诊断（不含完整 Schema 正文）。 */
export interface AgentSchemaCommitDiagnostics {
  /** 基准页组件摘要 */
  baselineComponents: ComponentSummary[];
  /** 基准页 bindings.source */
  baselineSources: string[];
  /** Agent 返回组件摘要 */
  agentComponents: ComponentSummary[];
  /** Agent 返回 bindings.source */
  agentSources: string[];
  /** 新增组件 id */
  addedComponentIds: string[];
  /** 删除组件 id */
  removedComponentIds: string[];
  /** 修改组件 id */
  changedComponentIds: string[];
  /** 未改组件 id */
  unchangedComponentIds: string[];
  /** 修改前已存在、且本轮未消除的语义错误 */
  preExistingErrors: string[];
  /** 本轮新引入的语义错误 */
  newIntroducedErrors: string[];
  /** 修改目标组件上的错误（阻断提交） */
  changedComponentErrors: string[];
  /** goal 是否嵌入了 currentSchema（由调用方填入） */
  currentSchemaEmbeddedInGoal?: boolean;
  /** Harness toolCalls（由调用方填入） */
  toolCalls?: number;
  /** 横向柱状图任务但未调用工具时的提示 */
  toolCallWarning?: string;
  /** Agent 整页输出被拒、已用基准页本地修补 */
  localSchemaRepairKind?: "horizontal-bar" | "delete-pie" | "restore-pie";
}

/** Agent 增量提交流程结果。 */
export interface AgentSchemaCommitResult {
  /** 是否允许提交 */
  ok: boolean;
  /** 解析后的 Schema；仅 ok 时有值 */
  data?: UISchema;
  /** 人类可读拒绝原因 */
  errors: string[];
  /** 允许提交但仍有历史契约问题时附带 */
  warnings: string[];
  /** 增量 / 语义诊断 */
  diagnostics: AgentSchemaCommitDiagnostics;
}

/**
 * 从上次成功文本或 activeSchema 解析增量修改基准。
 *
 * @param lastGoodSchemaText - 编辑器 / localStorage 中的 JSON
 * @param activeSchema - 当前渲染区 Schema；可能与文本不一致时以文本为准
 */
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

/**
 * 找出 next 相对 previous 在某个未改组件上新出现的错误。
 *
 * @param previousErrors - 修改前
 * @param nextErrors - 修改后
 * @param componentId - 组件 id
 */
/**
 * 增量 diff 失败是否主要由 Agent 删增组件引起（可尝试本地 orientation 修补）。
 *
 * @param errors - validateIncrementalEdit 错误
 */
function isStructuralAgentShapeFailure(errors: string[]): boolean {
  return errors.some(
    (message) =>
      /被意外删除/.test(message) ||
      /出现了原来没有的/.test(message) ||
      /组件数量/.test(message) ||
      /删除饼图后组件数量/.test(message) ||
      /不该新增的组件/.test(message) ||
      /增加饼图后组件数量/.test(message),
  );
}

function newErrorsOnComponent(
  previousErrors: Record<string, string[]>,
  nextErrors: Record<string, string[]>,
  componentId: string,
): string[] {
  const before = new Set(previousErrors[componentId] ?? []);
  const after = nextErrors[componentId] ?? [];
  return after.filter((message) => !before.has(message));
}

/**
 * Agent 返回 Schema 的增量提交流程：结构校验 → 增量 Diff → 分级语义校验。
 *
 * @param rawText - Agent 返回 JSON 文本
 * @param previous - 当前页面基准（可含历史语义错误）
 * @param userMessage - 用户本轮自然语言
 * @param options - 诊断补充字段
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
  const diagnostics: AgentSchemaCommitDiagnostics = {
    baselineComponents: previous ? summarizeComponents(previous) : [],
    baselineSources: previous ? collectBindingSources(previous) : [],
    agentComponents: [],
    agentSources: [],
    addedComponentIds: [],
    removedComponentIds: [],
    changedComponentIds: [],
    unchangedComponentIds: [],
    preExistingErrors: [],
    newIntroducedErrors: [],
    changedComponentErrors: [],
    currentSchemaEmbeddedInGoal: options?.currentSchemaEmbeddedInGoal,
    toolCalls: options?.toolCalls,
  };

  let parsed: ParseUiSchemaStructureResult;
  try {
    parsed = parseUiSchemaStructure(rawText);
  } catch {
    return {
      ok: false,
      errors: ["Agent 返回不是合法 JSON"],
      warnings: [],
      diagnostics,
    };
  }

  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.errors,
      warnings: [],
      diagnostics,
    };
  }

  const next = parsed.data;
  diagnostics.agentComponents = summarizeComponents(next);
  diagnostics.agentSources = collectBindingSources(next);

  if (previous) {
    let commitSchema = next;
    const diff = validateIncrementalEdit(previous, commitSchema, userMessage);
    const repairWarnings: string[] = [];
    if (!diff.ok) {
      const repair =
        isStructuralAgentShapeFailure(diff.errors) &&
        tryAgentLocalStructuralRepair(previous, next, userMessage);
      if (!repair) {
        return {
          ok: false,
          errors: diff.errors,
          warnings: [],
          diagnostics,
        };
      }
      commitSchema = repair.repaired;
      repairWarnings.push(repair.note);
      diagnostics.localSchemaRepairKind = repair.kind;
      const rediff = validateIncrementalEdit(previous, commitSchema, userMessage);
      if (!rediff.ok) {
        return {
          ok: false,
          errors: rediff.errors,
          warnings: [],
          diagnostics,
        };
      }
    }

    const idDiff = diffComponentIds(previous, commitSchema);
    diagnostics.addedComponentIds = idDiff.added;
    diagnostics.removedComponentIds = idDiff.removed;
    diagnostics.changedComponentIds = idDiff.changed;
    diagnostics.unchangedComponentIds = idDiff.unchanged;

    const prevSem = collectSemanticsErrorsByComponent(previous);
    const nextSem = collectSemanticsErrorsByComponent(commitSchema);

    for (const id of idDiff.added) {
      const errors = nextSem[id] ?? [];
      if (errors.length > 0) {
        diagnostics.newIntroducedErrors.push(...errors.map((message) => `[新增 ${id}] ${message}`));
      }
    }

    for (const id of idDiff.changed) {
      const errors = nextSem[id] ?? [];
      if (errors.length > 0) {
        diagnostics.changedComponentErrors.push(...errors.map((message) => `[修改 ${id}] ${message}`));
      }
    }

    for (const id of idDiff.unchanged) {
      const fresh = newErrorsOnComponent(prevSem, nextSem, id);
      if (fresh.length > 0) {
        diagnostics.newIntroducedErrors.push(...fresh.map((message) => `[未改 ${id}] ${message}`));
      }
      const carried = nextSem[id] ?? [];
      const had = prevSem[id] ?? [];
      for (const message of carried) {
        if (had.includes(message)) {
          diagnostics.preExistingErrors.push(`[历史 ${id}] ${message}`);
        }
      }
    }

    let blocking = [...diagnostics.newIntroducedErrors, ...diagnostics.changedComponentErrors];
    if (blocking.length > 0) {
      const restoreRepair = tryAgentLocalStructuralRepair(previous, commitSchema, userMessage);
      if (restoreRepair?.kind === "restore-pie") {
        commitSchema = restoreRepair.repaired;
        repairWarnings.push(restoreRepair.note);
        diagnostics.localSchemaRepairKind = restoreRepair.kind;
        const idDiff2 = diffComponentIds(previous, commitSchema);
        diagnostics.addedComponentIds = idDiff2.added;
        diagnostics.removedComponentIds = idDiff2.removed;
        diagnostics.changedComponentIds = idDiff2.changed;
        diagnostics.unchangedComponentIds = idDiff2.unchanged;
        const nextSem2 = collectSemanticsErrorsByComponent(commitSchema);
        diagnostics.newIntroducedErrors = [];
        diagnostics.changedComponentErrors = [];
        for (const id of idDiff2.added) {
          const errors = nextSem2[id] ?? [];
          if (errors.length > 0) {
            diagnostics.newIntroducedErrors.push(
              ...errors.map((message) => `[新增 ${id}] ${message}`),
            );
          }
        }
        for (const id of idDiff2.changed) {
          const errors = nextSem2[id] ?? [];
          if (errors.length > 0) {
            diagnostics.changedComponentErrors.push(
              ...errors.map((message) => `[修改 ${id}] ${message}`),
            );
          }
        }
        blocking = [...diagnostics.newIntroducedErrors, ...diagnostics.changedComponentErrors];
      }
      if (blocking.length > 0) {
        return {
          ok: false,
          errors: blocking,
          warnings: [],
          diagnostics,
        };
      }
    }

    const warnings = [...repairWarnings];
    if (diagnostics.preExistingErrors.length > 0) {
      warnings.push(
        `页面仍存在 ${diagnostics.preExistingErrors.length} 条历史 Manifest 问题，本次修改已保存，但相关组件可能无法完全正常运行。`,
        ...diagnostics.preExistingErrors,
      );
    }

    if (/横向/.test(userMessage) && /柱状图/.test(userMessage)) {
      const calls = options?.toolCalls ?? 0;
      if (calls < 1) {
        diagnostics.toolCallWarning =
          "本轮 Harness 未调用 get_bar_chart_definition（toolCalls=0），orientation 未通过工具核对；请确认 Agent 已加载 Prompt v1.1。";
        warnings.push(diagnostics.toolCallWarning);
      }
    }

    return { ok: true, data: commitSchema, errors: [], warnings, diagnostics };
  }

  const fullSem = collectSemanticsErrorsByComponent(next);
  const allErrors = Object.values(fullSem).flat();
  if (allErrors.length > 0) {
    return {
      ok: false,
      errors: allErrors,
      warnings: [],
      diagnostics,
    };
  }

  return { ok: true, data: next, errors: [], warnings: [], diagnostics };
}