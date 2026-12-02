/**
 * 开发环境 Mock→地图链路追踪（步骤 1–10，见任务验收文档）。
 * 生产构建中 no-op。
 */

/** 追踪步骤编号 */
export type MapMockTraceStep = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

/**
 * 输出单步追踪日志。
 *
 * @param step - 步骤编号
 * @param label - 步骤简述
 * @param detail - 附加数据
 */
export function traceMapMockPipeline(
  step: MapMockTraceStep,
  label: string,
  detail?: unknown,
): void {
  const isDev =
    typeof import.meta !== "undefined" &&
    Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
  if (!isDev) return;
  if (detail !== undefined) {
    console.info(`[MapMockTrace#${step}] ${label}`, detail);
  } else {
    console.info(`[MapMockTrace#${step}] ${label}`);
  }
}

/**
 * 从 FeatureCollection 提取 SAT-001 摘要，便于对比 Mock 与地图。
 *
 * @param fc - GeoJSON 集合
 */
export function summarizeSat001(fc: unknown): Record<string, unknown> | null {
  if (fc === null || typeof fc !== "object") return null;
  const record = fc as {
    features?: Array<{
      id?: string | number;
      geometry?: { coordinates?: number[] };
      properties?: Record<string, unknown>;
    }>;
  };
  const f = record.features?.find(
    (item) =>
      String(item.id) === "SAT-001" ||
      String(item.properties?.id) === "SAT-001",
  );
  if (!f) return null;
  const c = f.geometry?.coordinates;
  return {
    id: "SAT-001",
    coordinates: c ? [c[0], c[1]] : null,
    status: f.properties?.status,
    name: f.properties?.name,
  };
}