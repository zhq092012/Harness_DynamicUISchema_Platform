/**
 * 前端与 Agent 请求共用的业务模式类型（re-export）。
 */
export type {
  GenerationMode,
} from "../../shared/agent/generationMode.js";

export {
  GENERATION_MODES,
  HARNESS_GENERATION_MODE_TAG_PREFIX,
  harnessGenerationModeTag,
  inferGenerationModeFromMessage,
  parseGenerationMode,
  resolvePreferBusinessReport,
} from "../../shared/agent/generationMode.js";

import { parseGenerationMode, type GenerationMode } from "../../shared/agent/generationMode.js";

/** 刷新后恢复生成模式下拉的本地键。 */
export const GENERATION_MODE_STORAGE_KEY = "harness.generationMode";

/**
 * 读取上次选择的生成模式。
 *
 * @param storage - localStorage
 * @returns 合法模式；没有或无法识别时为 undefined
 */
export function readStoredGenerationMode(storage: Pick<Storage, "getItem">): GenerationMode | undefined {
  const mode = parseGenerationMode(storage.getItem(GENERATION_MODE_STORAGE_KEY));
  return mode === "data-dashboard" || mode === "situation-dashboard" || mode === "cloudmap" ? "dashboard" : mode;
}

/**
 * 记住当前生成模式，供刷新后恢复。
 *
 * @param storage - localStorage
 * @param mode - 用户选中的模式
 */
export function writeStoredGenerationMode(storage: Pick<Storage, "setItem">, mode: GenerationMode): void {
  storage.setItem(GENERATION_MODE_STORAGE_KEY, mode);
}
