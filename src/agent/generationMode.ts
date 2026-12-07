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