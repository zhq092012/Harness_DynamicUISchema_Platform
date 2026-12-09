/**
 * UI Schema 相关的 Schema 定义。
 */
import { z } from "zod";
import { componentLayoutSchema, pageLayoutSchema } from "@/schema/layoutSchema";
import { coerceRawAgentUiSchema, normalizeAgentUiSchema } from "@/schema/normalizeAgentSchema";
import { validateUILayoutSemantics } from "@/runtime/layoutValidation";
import { validateUISchemaSemantics } from "@/schema/schemaValidator";

/**
 * MetricCard 在 Schema 中允许的 status 取值。
 */
const metricCardStatusSchema = z.enum(["normal", "success", "warning", "danger"]);

/**
 * 单字段数据绑定：source + path，不含表达式。
 */
export const bindingReferenceSchema = z.object({
  source: z.string().min(1, "bindings.source 不能为空"),
  path: z.string().min(1, "bindings.path 不能为空"),
});

/**
 * 单条事件 → Action 绑定。
 */
export const schemaEventBindingSchema = z.object({
  action: z.string().min(1, "events.action 不能为空"),
  args: z.record(z.string(), z.unknown()).optional(),
});

/**
 * UI Schema 中单个组件实例的描述（Zod 运行时校验）。
 */
export const uiSchemaComponentSchema = z
  .object({
    /** 实例唯一 id，用于列表 key 与稳定更新 */
    id: z.string().min(1, "组件 id 不能为空"),
    /** 注册表中的组件类型 */
    type: z.string().min(1, "组件 type 不能为空"),
    /** 静态配置 props（不含应由 bindings 提供的动态字段） */
    props: z.record(z.string(), z.unknown()),
    /** 动态字段与 DataSource 的映射，可选 */
    bindings: z.record(z.string(), bindingReferenceSchema).optional(),
    /** 组件事件与 Action 的映射，可选 */
    events: z.record(z.string(), schemaEventBindingSchema).optional(),
    /** 组件在页面栅格中的占位（可选；缺省沿用 1.0 自动布局） */
    layout: componentLayoutSchema.optional(),
  })
  .superRefine((comp, ctx) => {
    if (!comp.bindings) return;
    for (const key of Object.keys(comp.bindings)) {
      if (key in comp.props) {
        ctx.addIssue({
          code: "custom",
          message: `组件 ${comp.id}: 动态字段 "${key}" 应放在 bindings 中，不应出现在 props`,
          path: ["props", key],
        });
      }
    }
  });

/**
 * Harness Agent 返回的 UI Schema 根结构（Zod）。
 */
export const uiSchemaSchema = z.object({
  version: z.literal("1.0"),
  title: z.string(),
  /** 页面级栅格布局（可选） */
  layout: pageLayoutSchema.optional(),
  components: z.array(uiSchemaComponentSchema).min(1, "至少包含一个组件"),
});

/** 从 Zod 推导的 UI Schema 根类型 */
export type UISchema = z.infer<typeof uiSchemaSchema>;

/** UI Schema 中的单条组件实例类型 */
export type UISchemaComponent = z.infer<typeof uiSchemaComponentSchema>;

/** 单条绑定引用类型 */
export type BindingReference = z.infer<typeof bindingReferenceSchema>;

/** 单条事件绑定类型 */
export type SchemaEventBinding = z.infer<typeof schemaEventBindingSchema>;

/**
 * Schema 解析成功时的结果。
 */
export interface ParseUiSchemaSuccess {
  success: true;
  data: UISchema;
}

/**
 * Schema 解析失败时的结果。
 */
export interface ParseUiSchemaFailure {
  success: false;
  /** 人类可读错误信息列表 */
  errors: string[];
}

/** parseUiSchema 的联合返回类型 */
export type ParseUiSchemaResult = ParseUiSchemaSuccess | ParseUiSchemaFailure;

/** 仅 Zod 结构校验的结果。 */
export type ParseUiSchemaStructureResult = ParseUiSchemaSuccess | ParseUiSchemaFailure;

/**
 * 仅做 JSON + Zod 结构校验，不执行 Manifest 语义校验。
 *
 * @param raw - JSON 文本
 */
export function parseUiSchemaStructure(raw: string): ParseUiSchemaStructureResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    const message = e instanceof Error ? e.message : "JSON 解析失败";
    return { success: false, errors: [`JSON 格式错误: ${message}`] };
  }

  const coerced =
    json !== null && typeof json === "object" ? coerceRawAgentUiSchema(json) : json;
  const normalized =
    coerced !== null && typeof coerced === "object" && "components" in coerced
      ? normalizeAgentUiSchema(coerced as UISchema)
      : coerced;

  const result = uiSchemaSchema.safeParse(normalized);
  if (!result.success) {
    const errors = result.error.issues.map(
      (issue) => `${issue.path.join(".") || "root"}: ${issue.message}`,
    );
    return { success: false, errors };
  }

  return { success: true, data: result.data };
}

/**
 * 将原始 JSON 文本解析并校验为 UISchema。
 * 不使用 eval；仅 JSON.parse + Zod。
 *
 * @param raw - 编辑器中的 JSON 字符串
 * @returns 校验成功则返回 data，否则返回 errors
 */
export function parseUiSchema(raw: string): ParseUiSchemaResult {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    const message = e instanceof Error ? e.message : "JSON 解析失败";
    return { success: false, errors: [`JSON 格式错误: ${message}`] };
  }

  const coerced =
    json !== null && typeof json === "object" ? coerceRawAgentUiSchema(json) : json;
  const normalized =
    coerced !== null && typeof coerced === "object" && "components" in coerced
      ? normalizeAgentUiSchema(coerced as UISchema)
      : coerced;

  const result = uiSchemaSchema.safeParse(normalized);
  if (!result.success) {
    const errors = result.error.issues.map(
      (issue) => `${issue.path.join(".") || "root"}: ${issue.message}`,
    );
    return { success: false, errors };
  }

  // 语义校验
  const semantic = validateUISchemaSemantics(result.data);
  // 如果语义校验失败，则返回错误
  if (!semantic.success) {
    return { success: false, errors: semantic.errors };
  }

  // 布局语义校验
  const layoutErrors = validateUILayoutSemantics(result.data);
  // 如果布局语义校验失败，则返回错误
  if (layoutErrors.length > 0) {
    return { success: false, errors: layoutErrors };
  }

  return { success: true, data: result.data };
}

/**
 * 默认示例 Schema：静态 props + bindings，业务数据来自 satelliteOverview。
 */
export const DEFAULT_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "卫星态势监控",
  components: [
    {
      id: "satellite-total",
      type: "metric-card",
      props: {
        title: "卫星总数",
        unit: "颗",
        status: "normal",
      },
      bindings: {
        value: {
          source: "satelliteOverview",
          path: "total",
        },
      },
    },
    {
      id: "satellite-normal",
      type: "metric-card",
      props: {
        title: "正常卫星",
        unit: "颗",
        status: "success",
      },
      bindings: {
        value: {
          source: "satelliteOverview",
          path: "normal",
        },
      },
    },
    {
      id: "satellite-abnormal",
      type: "metric-card",
      props: {
        title: "异常卫星",
        unit: "颗",
        status: "danger",
      },
      bindings: {
        value: {
          source: "satelliteOverview",
          path: "abnormal",
        },
      },
    },
    {
      id: "satellite-type-bar",
      type: "bar-chart",
      props: {
        title: "卫星类型分布",
        categoryField: "category",
        valueField: "count",
      },
      bindings: {
        data: {
          source: "satelliteTypeStats",
          path: "rows",
        },
        selectedCategory: {
          source: "uiState",
          path: "selectedType",
        },
      },
      events: {
        "category-click": {
          action: "setSatelliteTypeFilter",
          args: {
            type: "$event.category",
          },
        },
      },
    },
    {
      id: "satellite-inventory-table",
      type: "data-table",
      props: {
        title: "卫星列表",
        rowKey: "id",
        columns: [
          { field: "id", label: "编号" },
          { field: "name", label: "名称" },
          { field: "type", label: "类型" },
          { field: "status", label: "状态" },
        ],
      },
      bindings: {
        data: {
          source: "satelliteView",
          path: "filteredSatellites",
        },
        selectedRowId: {
          source: "uiState",
          path: "selectedSatelliteId",
        },
      },
      events: {
        "row-click": {
          action: "selectSatellite",
          args: {
            id: "$event.id",
          },
        },
        "clear-filter": {
          action: "clearSatelliteFilter",
        },
      },
    },
  ],
};

/** 编辑器初始 JSON 文本（格式化） */
export const DEFAULT_UI_SCHEMA_JSON = JSON.stringify(DEFAULT_UI_SCHEMA, null, 2);

/**
 * 仅饼图的本地测试 Schema（绑定 satelliteTypeStats.rows）。
 */
export const PIE_CHART_TEST_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "饼图组件测试",
  components: [
    {
      id: "satellite-type-pie",
      type: "pie-chart",
      props: {
        title: "卫星类型分布（饼图）",
        categoryField: "category",
        valueField: "count",
        showLegend: true,
        showLabel: true,
        showPercentage: true,
        innerRadius: 0,
        height: 280,
      },
      bindings: {
        data: { source: "satelliteTypeStats", path: "rows" },
      },
      events: {
        "segment-click": {
          action: "setSatelliteTypeFilter",
          args: { type: "$event.category" },
        },
      },
    },
  ],
};

/** 环形图测试 Schema（innerRadius 40%） */
export const PIE_CHART_DONUT_UI_SCHEMA: UISchema = {
  ...PIE_CHART_TEST_UI_SCHEMA,
  title: "环形图组件测试",
  components: [
    {
      ...PIE_CHART_TEST_UI_SCHEMA.components[0],
      id: "satellite-type-donut",
      props: {
        ...PIE_CHART_TEST_UI_SCHEMA.components[0].props,
        title: "卫星类型分布（环形图）",
        innerRadius: "40%",
      },
    },
  ],
};

/** 在默认态势页基础上追加饼图，不影响单独加载默认 Schema */
export const DEFAULT_WITH_PIE_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "卫星态势监控（含饼图）",
  components: [
    ...DEFAULT_UI_SCHEMA.components,
    {
      id: "satellite-type-pie",
      type: "pie-chart",
      props: {
        title: "卫星类型分布（饼图）",
        categoryField: "category",
        valueField: "count",
        showLegend: true,
        showLabel: false,
        showPercentage: true,
        innerRadius: 0,
        height: 280,
      },
      bindings: {
        data: { source: "satelliteTypeStats", path: "rows" },
      },
      events: {
        "segment-click": {
          action: "setSatelliteTypeFilter",
          args: { type: "$event.category" },
        },
      },
    },
  ],
};

/** 饼图测试 Schema JSON 文本 */
export const PIE_CHART_TEST_UI_SCHEMA_JSON = JSON.stringify(PIE_CHART_TEST_UI_SCHEMA, null, 2);
/** 环形图测试 Schema JSON 文本 */
export const PIE_CHART_DONUT_UI_SCHEMA_JSON = JSON.stringify(PIE_CHART_DONUT_UI_SCHEMA, null, 2);
/** 默认态势页基础上追加饼图 Schema JSON 文本 */
export const DEFAULT_WITH_PIE_UI_SCHEMA_JSON = JSON.stringify(DEFAULT_WITH_PIE_UI_SCHEMA, null, 2);

/** 双系列折线图测试 Schema */
export const LINE_CHART_DUAL_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "折线图双系列测试",
  components: [
    {
      id: "satellite-trend-line",
      type: "line-chart",
      props: {
        title: "卫星数量趋势",
        xField: "time",
        series: [
          { field: "normal", name: "正常卫星" },
          { field: "abnormal", name: "异常卫星" },
        ],
        showLegend: true,
        showTooltip: true,
        smooth: true,
        showSymbol: true,
        xAxisName: "时间",
        yAxisName: "数量",
        height: 280,
      },
      bindings: {
        data: { source: "satelliteTrend", path: "rows" },
      },
    },
  ],
};

/** 单系列折线图测试 Schema */
export const LINE_CHART_SINGLE_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "折线图单系列测试",
  components: [
    {
      id: "satellite-abnormal-line",
      type: "line-chart",
      props: {
        title: "异常卫星趋势",
        xField: "time",
        series: [{ field: "abnormal", name: "异常卫星" }],
        showLegend: false,
        showTooltip: true,
        smooth: false,
        showSymbol: true,
        height: 280,
      },
      bindings: {
        data: { source: "satelliteTrend", path: "rows" },
      },
    },
  ],
};

export const LINE_CHART_DUAL_UI_SCHEMA_JSON = JSON.stringify(LINE_CHART_DUAL_UI_SCHEMA, null, 2);
export const LINE_CHART_SINGLE_UI_SCHEMA_JSON = JSON.stringify(LINE_CHART_SINGLE_UI_SCHEMA, null, 2);

/** 离线地图默认 Schema（scheme: xyz） */
export const MAP_2D_DEFAULT_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "离线二维地图",
  components: [
    {
      id: "offline-map-base",
      type: "map-2d",
      props: {
        title: "离线底图（XYZ）",
        height: 420,
        center: [116.4, 39.9],
        zoom: 5,
        minZoom: 4,
        maxZoom: 8,
        tileScheme: "xyz",
      },
    },
  ],
};

/** 中国区域高缩放 */
export const MAP_2D_CHINA_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "离线地图 · 中国视角",
  components: [
    {
      id: "offline-map-base",
      type: "map-2d",
      props: {
        title: "中国区域 zoom 7",
        height: 420,
        center: [116.4, 39.9],
        zoom: 7,
        minZoom: 4,
        maxZoom: 8,
        tileScheme: "xyz",
      },
    },
  ],
};

/** TMS scheme 对比 */
export const MAP_2D_TMS_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "离线地图 · TMS 对比",
  components: [
    {
      id: "offline-map-base",
      type: "map-2d",
      props: {
        title: "TMS scheme 对比",
        height: 420,
        center: [116.4, 39.9],
        zoom: 6,
        minZoom: 4,
        maxZoom: 8,
        tileScheme: "tms",
      },
    },
  ],
};

/** 离线地图默认 Schema JSON 文本 */
export const MAP_2D_DEFAULT_UI_SCHEMA_JSON = JSON.stringify(
  MAP_2D_DEFAULT_UI_SCHEMA,
  null,
  2,
);
/** 中国区域高缩放 Schema JSON 文本 */
export const MAP_2D_CHINA_UI_SCHEMA_JSON = JSON.stringify(MAP_2D_CHINA_UI_SCHEMA, null, 2);
/** TMS scheme 对比 Schema JSON 文本 */
export const MAP_2D_TMS_UI_SCHEMA_JSON = JSON.stringify(MAP_2D_TMS_UI_SCHEMA, null, 2);

/** 场景 A：底图 + 国界 + 填充 */
export const MAP_2D_WORLD_FULL_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "世界地图 · 全图层",
  components: [
    {
      id: "offline-map-base",
      type: "map-2d",
      props: {
        title: "场景A：底图+边界+填充",
        height: 420,
        center: [116.4, 39.9],
        zoom: 6,
        minZoom: 4,
        maxZoom: 8,
        tileScheme: "xyz",
        showWorldBoundary: true,
        showWorldFill: true,
        worldBoundaryColor: "#64748b",
        worldBoundaryWidth: 0.8,
        worldFillColor: "#4F83CC",
        worldFillOpacity: 0.08,
      },
    },
  ],
};

/** 场景 B：仅国家边界 */
export const MAP_2D_WORLD_BOUNDARY_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "世界地图 · 仅边界",
  components: [
    {
      id: "offline-map-base",
      type: "map-2d",
      props: {
        title: "场景B：仅国界",
        height: 420,
        center: [116.4, 39.9],
        zoom: 6,
        tileScheme: "xyz",
        showWorldBoundary: true,
        showWorldFill: false,
      },
    },
  ],
};

/** 场景 C：纯离线底图 */
export const MAP_2D_WORLD_RASTER_ONLY_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "世界地图 · 纯底图",
  components: [
    {
      id: "offline-map-base",
      type: "map-2d",
      props: {
        title: "场景C：纯栅格",
        height: 420,
        center: [116.4, 39.9],
        zoom: 5,
        tileScheme: "xyz",
        showWorldBoundary: false,
        showWorldFill: false,
      },
    },
  ],
};

/** 场景 A：底图 + 国界 + 填充 Schema JSON 文本 */
export const MAP_2D_WORLD_FULL_UI_SCHEMA_JSON = JSON.stringify(
  MAP_2D_WORLD_FULL_UI_SCHEMA,
  null,
  2,
);
/** 场景 B：仅国家边界 Schema JSON 文本 */
export const MAP_2D_WORLD_BOUNDARY_UI_SCHEMA_JSON = JSON.stringify(
  MAP_2D_WORLD_BOUNDARY_UI_SCHEMA,
  null,
  2,
);
/** 场景 C：纯离线底图 Schema JSON 文本 */
export const MAP_2D_WORLD_RASTER_ONLY_UI_SCHEMA_JSON = JSON.stringify(
  MAP_2D_WORLD_RASTER_ONLY_UI_SCHEMA,
  null,
  2,
);

/** 卫星与地面站业务点地图 */
export const MAP_2D_SATELLITE_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "卫星态势地图",
  components: [
    {
      id: "satellite-map",
      type: "map-2d",
      props: {
        title: "卫星与地面站分布",
        center: [116.4, 39.9],
        zoom: 5,
        height: 520,
        minZoom: 4,
        maxZoom: 8,
        tileScheme: "xyz",
        showWorldBoundary: true,
        showWorldFill: true,
        showBusinessPoints: true,
        showPointLabels: true,
        showSatelliteTracks: true,
      },
      bindings: {
        geojson: { source: "satelliteMapData", path: "featureCollection" },
        tracks: { source: "satelliteMapData", path: "trackCollection" },
      },
    },
  ],
};

/** 卫星与地面站业务点地图 Schema JSON 文本 */
export const MAP_2D_SATELLITE_UI_SCHEMA_JSON = JSON.stringify(
  MAP_2D_SATELLITE_UI_SCHEMA,
  null,
  2,
);

/** 地图点击与表格行共用 uiState.selectedSatelliteId */
export const MAP_2D_LINKAGE_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "卫星地图与表格联动",
  components: [
    {
      id: "satellite-total",
      type: "metric-card",
      props: {
        title: "卫星总数",
        unit: "颗",
        status: "normal",
      },
      bindings: {
        value: { source: "satelliteOverview", path: "total" },
      },
    },
    {
      id: "satellite-map",
      type: "map-2d",
      props: {
        title: "卫星与地面站分布",
        center: [116.4, 39.9],
        zoom: 5,
        height: 520,
        minZoom: 4,
        maxZoom: 8,
        tileScheme: "xyz",
        showWorldBoundary: true,
        showWorldFill: true,
        showBusinessPoints: true,
        showPointLabels: true,
        showSatelliteTracks: false,
      },
      bindings: {
        geojson: { source: "satelliteMapData", path: "featureCollection" },
        selectedFeatureId: { source: "uiState", path: "selectedSatelliteId" },
      },
      events: {
        "feature-click": {
          action: "selectSatellite",
          args: { id: "$event.id" },
        },
      },
    },
    {
      id: "satellite-inventory-table",
      type: "data-table",
      props: {
        title: "卫星列表",
        rowKey: "id",
        columns: [
          { field: "id", label: "编号" },
          { field: "name", label: "名称" },
          { field: "type", label: "类型" },
          { field: "status", label: "状态" },
        ],
      },
      bindings: {
        data: { source: "satelliteView", path: "filteredSatellites" },
        selectedRowId: { source: "uiState", path: "selectedSatelliteId" },
      },
      events: {
        "row-click": {
          action: "selectSatellite",
          args: { id: "$event.id" },
        },
        "clear-filter": {
          action: "clearSatelliteSelection",
        },
      },
    },
  ],
};

/** 地图点击与表格行共用 uiState.selectedSatelliteId Schema JSON 文本 */
export const MAP_2D_LINKAGE_UI_SCHEMA_JSON = JSON.stringify(
  MAP_2D_LINKAGE_UI_SCHEMA,
  null,
  2,
);

/** 场景 B：态势 + 静态轨迹 + 表格联动 */
export const MAP_2D_LINKAGE_TRACKS_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "卫星地图轨迹与表格联动",
  components: MAP_2D_LINKAGE_UI_SCHEMA.components.map((component) => {
    if (component.id !== "satellite-map") return { ...component };
    return {
      ...component,
      props: { ...component.props, showSatelliteTracks: true },
      bindings: {
        ...component.bindings,
        tracks: { source: "satelliteMapData", path: "trackCollection" },
      },
    };
  }),
};

/** 场景 B：态势 + 静态轨迹 + 表格联动 Schema JSON 文本 */
export const MAP_2D_LINKAGE_TRACKS_UI_SCHEMA_JSON = JSON.stringify(
  MAP_2D_LINKAGE_TRACKS_UI_SCHEMA,
  null,
  2,
);

/** 场景 C：动态轨迹 + 时间轴 + 表格联动 */
export const MAP_2D_DYNAMIC_SIMULATION_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "卫星动态轨迹仿真",
  components: [
    ...MAP_2D_LINKAGE_UI_SCHEMA.components
      .filter((c) => c.id === "satellite-total" || c.id === "satellite-inventory-table")
      .map((c) => ({ ...c })),
    {
      id: "satellite-map",
      type: "map-2d",
      props: {
        title: "卫星动态态势",
        center: [116.4, 39.9],
        zoom: 5,
        height: 520,
        minZoom: 4,
        maxZoom: 8,
        tileScheme: "xyz",
        showWorldBoundary: true,
        showWorldFill: true,
        showBusinessPoints: true,
        showPointLabels: true,
        showSatelliteTracks: true,
      },
      bindings: {
        geojson: { source: "simulationMapView", path: "featureCollection" },
        tracks: { source: "simulationMapView", path: "trackCollection" },
        selectedFeatureId: { source: "uiState", path: "selectedSatelliteId" },
      },
      events: {
        "feature-click": {
          action: "selectSatellite",
          args: { id: "$event.id" },
        },
      },
    },
    {
      id: "satellite-simulation-timeline",
      type: "simulation-timeline",
      props: { title: "卫星运行时间轴" },
      bindings: {
        startTime: { source: "simulationState", path: "startTime" },
        endTime: { source: "simulationState", path: "endTime" },
        currentTime: { source: "simulationState", path: "currentTime" },
        isPlaying: { source: "simulationState", path: "isPlaying" },
        playbackSpeed: { source: "simulationState", path: "playbackSpeed" },
      },
      events: {
        seek: { action: "setSimulationTime", args: { time: "$event.time" } },
        play: { action: "playSimulation" },
        pause: { action: "pauseSimulation" },
        "speed-change": { action: "setPlaybackSpeed", args: { speed: "$event.speed" } },
        reset: { action: "resetSimulation" },
      },
    },
  ],
};

/** 场景 C：动态轨迹 + 时间轴 + 表格联动 Schema JSON 文本 */
export const MAP_2D_DYNAMIC_SIMULATION_UI_SCHEMA_JSON = JSON.stringify(
  MAP_2D_DYNAMIC_SIMULATION_UI_SCHEMA,
  null,
  2,
);

/** 监视区域 + 卫星点位 */
export const MAP_2D_REGIONS_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "卫星态势与监视区域",
  components: [
    {
      id: "satellite-map",
      type: "map-2d",
      props: {
        title: "卫星与监视区域",
        center: [116.4, 39.9],
        zoom: 5,
        height: 520,
        showBusinessPoints: true,
        showPointLabels: true,
        showSatelliteTracks: false,
        showRegions: true,
        showRegionLabels: true,
      },
      bindings: {
        geojson: { source: "satelliteMapData", path: "featureCollection" },
        regions: { source: "satelliteMapData", path: "regionCollection" },
        selectedFeatureId: { source: "uiState", path: "selectedSatelliteId" },
        selectedRegionId: { source: "uiState", path: "selectedRegionId" },
      },
      events: {
        "feature-click": {
          action: "selectSatellite",
          args: { id: "$event.id" },
        },
        "region-click": {
          action: "selectRegion",
          args: { id: "$event.regionId" },
        },
      },
    },
  ],
};

/** 监视区域 + 卫星点位 Schema JSON 文本 */
export const MAP_2D_REGIONS_UI_SCHEMA_JSON = JSON.stringify(
  MAP_2D_REGIONS_UI_SCHEMA,
  null,
  2,
);

/** 卫星通信拓扑图谱（graph-view + 节点点击联动） */
export const GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA: UISchema = {
  version: "1.0",
  title: "卫星通信关系图",
  components: [
    {
      id: "satellite-topology",
      type: "graph-view",
      props: {
        title: "卫星与地面站通信关系",
        height: 520,
        layout: "force",
        fitView: true,
        showNodeLabels: true,
        showEdgeLabels: true,
        showToolbar: true,
        showLegend: true,
        selectable: true,
        draggable: true,
        zoomable: true,
      },
      bindings: {
        data: { source: "satelliteTopologyGraph", path: "graph" },
        selectedNodeId: { source: "uiState", path: "selectedGraphNodeId" },
      },
      events: {
        "node-click": {
          action: "selectGraphNode",
          args: { id: "$event.nodeId" },
        },
      },
    },
  ],
};

/** 卫星通信拓扑图谱（graph-view + 节点点击联动） Schema JSON 文本 */
export const GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA_JSON = JSON.stringify(
  GRAPH_VIEW_SATELLITE_LINK_UI_SCHEMA,
  null,
  2,
);

/** MetricCard status 枚举 */
export { metricCardStatusSchema };