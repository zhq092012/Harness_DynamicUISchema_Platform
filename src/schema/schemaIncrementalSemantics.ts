import { diffComponentIds } from "@/schema/schemaDiagnostics";
import { collectSemanticsErrorsByComponent } from "@/schema/schemaValidator";
import type { UISchema } from "@/schema/uiSchema";

/** 分级语义校验汇总。 */
export interface IncrementalSemanticReport {
  newIntroducedErrors: string[];
  changedComponentErrors: string[];
  preExistingErrors: string[];
  blocking: string[];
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
 * 对比 baseline 与 candidate 的组件级语义错误。
 *
 * @param baseline - 修改前
 * @param candidate - 待提交
 */
export function evaluateIncrementalSemantics(
  baseline: UISchema,
  candidate: UISchema,
): IncrementalSemanticReport {
  const idDiff = diffComponentIds(baseline, candidate);
  const prevSem = collectSemanticsErrorsByComponent(baseline);
  const nextSem = collectSemanticsErrorsByComponent(candidate);

  const newIntroducedErrors: string[] = [];
  const changedComponentErrors: string[] = [];
  const preExistingErrors: string[] = [];

  for (const id of idDiff.added) {
    const errors = nextSem[id] ?? [];
    for (const message of errors) {
      newIntroducedErrors.push(`[新增 ${id}] ${message}`);
    }
  }

  for (const id of idDiff.changed) {
    const errors = nextSem[id] ?? [];
    for (const message of errors) {
      changedComponentErrors.push(`[修改 ${id}] ${message}`);
    }
  }

  for (const id of idDiff.unchanged) {
    const fresh = newErrorsOnComponent(prevSem, nextSem, id);
    for (const message of fresh) {
      newIntroducedErrors.push(`[未改 ${id}] ${message}`);
    }
    const carried = nextSem[id] ?? [];
    const had = prevSem[id] ?? [];
    for (const message of carried) {
      if (had.includes(message)) {
        preExistingErrors.push(`[历史 ${id}] ${message}`);
      }
    }
  }

  return {
    newIntroducedErrors,
    changedComponentErrors,
    preExistingErrors,
    blocking: [...newIntroducedErrors, ...changedComponentErrors],
  };
}

/**
 * 从错误文案粗分到 DataSource / Action / Manifest 桶（诊断展示）。
 *
 * @param messages - 错误列表
 */
export function bucketSemanticErrors(messages: string[]): {
  manifestErrors: string[];
  datasourceErrors: string[];
  actionErrors: string[];
} {
  const manifestErrors: string[] = [];
  const datasourceErrors: string[] = [];
  const actionErrors: string[] = [];
  for (const message of messages) {
    if (/数据源|DataSource|\.path|未在运行时注册/.test(message)) {
      datasourceErrors.push(message);
    } else if (/Action|事件|参数/.test(message)) {
      actionErrors.push(message);
    } else {
      manifestErrors.push(message);
    }
  }
  return { manifestErrors, datasourceErrors, actionErrors };
}