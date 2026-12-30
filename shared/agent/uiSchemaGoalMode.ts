/**
 * 区分「从零生成整页 UI Schema」与「在 currentSchema 上增量修改」的自然语言意图。
 * 供 composeHarnessGoal 与 App 提交基线选择共用。
 */

/** 明显为增量改页、而非整页重做的措辞。 */
const INCREMENTAL_UI_SCHEMA_MESSAGE =
  /改为|改成|将[^。；\n]{0,24}改|删除|去掉|移除|恢复|改回|横向|竖向|纵向|仅改|只改|保持不变|在现有|在当前|基于当前|在地图上|监视区域|增加轨迹|时间轴|不要时间轴|联动|点选|把[^。；\n]{0,12}改/;

/** 从零建站 / 整页生成类措辞（需与页面类名词搭配或自带大屏描述）。 */
const GREENFIELD_VERB =
  /生成(一个|一页|个)?|做(一个|一页)|新建|重新(?:做|设计|生成)|从零|搭建|建(一个|一页)|设计一(个|页)/;

const GREENFIELD_NOUN = /大屏|页面|仪表盘|监控|建站|整页|ui[- ]?schema/i;

const GREENFIELD_PHRASE = /生成[^。；\n]{0,40}监控大屏|运营监控|指标大盘/;

/**
 * 是否应按「零基整页」组装 goal（不嵌入 CURRENT_UI_SCHEMA_DATA）。
 *
 * @param message - 用户本轮自然语言（未拼接系统附录）
 */
export function isGreenfieldUiSchemaPageRequest(message: string): boolean {
  const text = message.trim();
  if (!text) {
    return false;
  }
  if (INCREMENTAL_UI_SCHEMA_MESSAGE.test(text) && !GREENFIELD_PHRASE.test(text)) {
    return false;
  }
  if (GREENFIELD_PHRASE.test(text)) {
    return true;
  }
  if (GREENFIELD_VERB.test(text) && GREENFIELD_NOUN.test(text)) {
    return true;
  }
  if (/^生成页面/.test(text) || text === "生成页面") {
    return true;
  }
  return false;
}

/**
 * 提交 Agent 结果时是否使用上一页作为 repair 基线。
 *
 * @param message - 用户本轮自然语言
 * @param hasBaseline - 本地是否存在可解析的 lastGood Schema
 */
export function shouldUseBaselineForAgentSchemaCommit(
  message: string,
  hasBaseline: boolean,
  generationMode?: string,
): boolean {
  if (!hasBaseline || generationMode === "assistant-chat" || generationMode === "cloudmap" || generationMode === "static-html") {
    return false;
  }
  return !isGreenfieldUiSchemaPageRequest(message);
}
