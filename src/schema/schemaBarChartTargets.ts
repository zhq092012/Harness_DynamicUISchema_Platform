import type { UISchema } from "@/schema/uiSchema";

/** 柱状图目标选取结果。 */
export type BarChartTargetPick =
  | { ok: true; ids: string[] }
  | { ok: false; errors: string[] };

/**
 * 为方向类增量修改选取唯一目标柱状图：优先标题含「类型」，否则仅当页面只有一个 bar-chart。
 *
 * @param schema - 当前页面
 */
export function pickBarChartTargetIds(schema: UISchema): BarChartTargetPick {
  const bars = schema.components.filter((component) => component.type === "bar-chart");
  if (bars.length === 0) {
    return { ok: false, errors: ["当前页面没有柱状图"] };
  }

  const typeBars = bars.filter((component) =>
    String(component.props.title ?? "").includes("类型"),
  );
  if (typeBars.length === 1) {
    return { ok: true, ids: [typeBars[0]!.id] };
  }
  if (typeBars.length > 1) {
    return {
      ok: false,
      errors: ["存在多个标题含「类型」的柱状图，无法自动确定修改目标"],
    };
  }
  if (bars.length === 1) {
    return { ok: true, ids: [bars[0]!.id] };
  }
  return {
    ok: false,
    errors: [`当前页面有 ${bars.length} 个柱状图且无法通过标题区分目标，请明确指定要修改的图表`],
  };
}