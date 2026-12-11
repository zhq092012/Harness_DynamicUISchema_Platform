/**
 * query_cloudmap_anomalies 与 get_cloudmap_scenario 的入参校验。
 * 字段与 harness-mcp-server 已注册 schema、契约 0.1.0 第 4.2 节一致。
 * 未声明的字段会被拒绝，而不是忽略。
 */
import { z } from "zod";

/**
 * ISO-8601，允许小数秒和 Z 或数值时区。
 *
 * @param value - 待检查的时间字符串
 */
function isContractDateTime(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

/** 契约时间字符串。 */
const dateTimeSchema = z.string().refine(isContractDateTime, "必须是 ISO-8601 UTC 时间");

/** [经度, 纬度]。 */
const lonLatSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);

/** 异常类别。 */
const anomalyTypeSchema = z.enum(["EVENT", "TRAJECTORY"]);

/**
 * query_cloudmap_anomalies 入参。
 * 可选字段缺失时不要传空字符串。
 */
export const cloudMapAnomalyQuerySchema = z
  .object({
    /** EVENT / TRAJECTORY。 */
    anomalyTypes: z.array(anomalyTypeSchema).min(1).optional(),
    /** 闭区间，start 必须早于 end。 */
    timeRange: z
      .object({
        /** 开始。 */
        start: dateTimeSchema,
        /** 结束。 */
        end: dateTimeSchema,
      })
      .refine((range) => Date.parse(range.start) < Date.parse(range.end), {
        message: "timeRange.start 必须早于 timeRange.end",
      })
      .optional(),
    /** bbox、circle 或 polygon。 */
    region: z
      .discriminatedUnion("type", [
        z.object({
          /** bbox。 */
          type: z.literal("bbox"),
          /** [west, south, east, north]。 */
          bbox: z.tuple([
            z.number().min(-180).max(180),
            z.number().min(-90).max(90),
            z.number().min(-180).max(180),
            z.number().min(-90).max(90),
          ]),
        }),
        z.object({
          /** circle。 */
          type: z.literal("circle"),
          /** 圆心。 */
          center: z.object({
            /** 纬度。 */
            latitude: z.number().min(-90).max(90),
            /** 经度。 */
            longitude: z.number().min(-180).max(180),
          }),
          /** 半径，米。 */
          radiusMeters: z.number().positive().max(20_000_000),
        }),
        z.object({
          /** polygon。 */
          type: z.literal("polygon"),
          /** GeoJSON Polygon。 */
          polygon: z.object({
            /** GeoJSON 类型。 */
            type: z.literal("Polygon"),
            /** 外环至少 4 个 [经度, 纬度]。 */
            coordinates: z.array(z.array(lonLatSchema).min(4)).min(1),
          }),
        }),
      ])
      .optional(),
    /** 关键词。 */
    keyword: z.string().min(1).optional(),
    /** 机型。 */
    aircraftTypes: z.array(z.string().min(1)).optional(),
    /** 威胁分下限。 */
    minThreatScore: z.number().min(0).max(100).optional(),
    /** 页码。 */
    page: z.number().int().min(1).optional(),
    /** 页大小。 */
    pageSize: z.number().int().min(1).max(100).optional(),
    /** 排序。 */
    sort: z
      .array(
        z.object({
          /** 只支持 observedAt。 */
          field: z.enum(["observedAt"]),
          /** 方向。 */
          direction: z.enum(["asc", "desc"]),
        }),
      )
      .max(1)
      .optional(),
  })
  .strict();

/**
 * get_cloudmap_scenario 入参。scenarioId 可选。
 */
export const cloudMapScenarioInputSchema = z
  .object({
    /** 传入时必须是工具认识的场景 ID。 */
    scenarioId: z.string().min(1).optional(),
  })
  .strict();
