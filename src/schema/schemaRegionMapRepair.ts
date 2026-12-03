import { pickBarChartTargetIds } from "@/schema/schemaBarChartTargets";
import type { AuthorizedOperationPlan, SchemaOperation } from "@/schema/schemaOperation";
import type { UISchema } from "@/schema/uiSchema";

/**
 * 用户是否在描述地图监视区域或区域点击交互。
 *
 * @param message - 用户自然语言
 */
export function isRegionMapRequest(message: string): boolean {
  return /监视区域|管控区域|禁飞|显示区域|区域填充|多边形区域|点击区域|区域高亮|区域名称|选中区域/.test(
    message,
  );
}

/**
 * 为页面上的 map-2d 追加区域图层与 region-click 交互（确定性修补）。
 *
 * @param baseline - 当前 Schema
 */
export function planRegionMapUpdate(baseline: UISchema): AuthorizedOperationPlan {
  const maps = baseline.components.filter((component) => component.type === "map-2d");
  if (maps.length === 0) {
    return {
      intent: "region-map",
      operations: [],
      errors: ["当前页面没有 map-2d，无法配置监视区域"],
    };
  }
  if (maps.length > 1) {
    return {
      intent: "region-map",
      operations: [],
      errors: ["页面存在多个 map-2d，无法自动确定目标地图"],
    };
  }

  const map = maps[0]!;
  const operation: SchemaOperation = {
    type: "UPDATE",
    targetId: map.id,
    changes: {
      props: {
        showRegions: true,
        showRegionLabels: true,
      },
      bindings: {
        regions: { source: "satelliteMapData", path: "regionCollection" },
        selectedRegionId: { source: "uiState", path: "selectedRegionId" },
      },
      events: {
        "region-click": {
          action: "selectRegion",
          args: { id: "$event.regionId" },
        },
      },
    },
  };

  return { intent: "region-map", operations: [operation] };
}

/**
 * 避免与柱状图专项意图冲突。
 *
 * @param message - 用户原文
 */
export function shouldPreferRegionMapIntent(message: string): boolean {
  if (!isRegionMapRequest(message)) return false;
  if (/柱状图|柱图/.test(message) && /横向|竖向|纵向/.test(message)) {
    return false;
  }
  return true;
}

/** 供测试：柱状图目标选择不应与区域修补混用 */
export function unrelatedBarChartGuard(schema: UISchema): boolean {
  const pick = pickBarChartTargetIds(schema);
  return pick.ok;
}