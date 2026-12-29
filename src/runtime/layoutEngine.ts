import { fullWidthComponentTypes } from "@/registry/fullWidthComponentTypes";
import type { ComponentLayout, PageLayout } from "@/schema/layoutSchema";
import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";
import {
  collectComponentLayoutValidationErrors,
  collectPageLayoutValidationErrors,
} from "@/runtime/layoutValidation";

/** 与 SchemaRenderer 1.0 默认样式一致的间距（px） */
export const LEGACY_GRID_GAP_PX = 14;

/** 与 SchemaRenderer 1.0 auto-fit 一致的最小列宽（px）；显式 auto-fit 策略时仍可能使用 */
export const LEGACY_GRID_MIN_CELL_PX = 200;

/** 未配置 layout.columns 时的默认列数：最多 4 个指标卡等同宽并排，换行不拉伸整行 */
export const LEGACY_DEFAULT_PAGE_COLUMNS = 4;

/**
 * 页面栅格解析模式。
 */
export type PageGridMode =
  /** repeat(auto-fit, minmax(200px, 1fr))；仅显式策略启用 */
  | "auto-fit"
  /** 配置了 columns 或断点列数：repeat(N, minmax(0, 1fr)) */
  | "fixed-columns";

/**
 * 有效页面栅格参数（已合并断点）。
 */
export interface EffectivePageLayout {
  /** 栅格模式 */
  mode: PageGridMode;
  /** fixed-columns 时的列数；auto-fit 时为 undefined */
  columns?: number;
  /** 已格式化为 CSS 的 gap */
  gapCss: string;
  /** 应用于 grid 的 grid-template-columns */
  gridTemplateColumns: string;
}

/**
 * 单个组件解析后的栅格样式与诊断。
 */
export interface ResolvedComponentLayoutItem {
  /** 组件实例 id */
  componentId: string;
  /** 应用于栅格单元的 style（gridColumn / gridRow / minHeight） */
  style: Record<string, string>;
  /** 是否沿用 1.0 整行类型回退（无显式 layout 的宽组件） */
  legacyFullRow: boolean;
  /** 布局级错误（展示在组件位，不阻断其他组件） */
  layoutErrors: string[];
  /** 布局级警告（如 span 被钳制） */
  layoutWarnings: string[];
}

/**
 * Layout Resolver 对整页 Schema 的输出。
 */
export interface ResolvedSchemaLayout {
  /** 页面栅格 */
  page: EffectivePageLayout;
  /** 各组件 id → 布局项 */
  itemsById: Record<string, ResolvedComponentLayoutItem>;
  /** 页面级布局错误（如非法 breakpoints） */
  pageErrors: string[];
}

/**
 * 将 gap 配置格式化为 CSS 长度。
 *
 * @param gap - 数字（px）或 CSS 字符串
 * @param fallbackPx - 缺省 px
 */
export function formatLayoutGap(
  gap: number | string | undefined,
  fallbackPx: number = LEGACY_GRID_GAP_PX,
): string {
  if (gap === undefined) {
    return `${fallbackPx}px`;
  }
  if (typeof gap === "number") {
    return `${gap}px`;
  }
  return gap;
}

/**
 * 将 minHeight 格式化为 CSS 长度。
 *
 * @param minHeight - 数字（px）或 CSS 字符串
 */
export function formatMinHeight(minHeight: number | string | undefined): string | undefined {
  if (minHeight === undefined) return undefined;
  if (typeof minHeight === "number") {
    return `${minHeight}px`;
  }
  return minHeight;
}

/**
 * 根据容器宽度合并页面 layout 与断点，得到有效列数与 gap。
 *
 * @param pageLayout - Schema 根 layout；缺省为 {}
 * @param containerWidthPx - 预览容器宽度；undefined 时仅用根级 columns/gap
 */
export function resolveEffectivePageLayout(
  pageLayout: PageLayout | undefined,
  containerWidthPx?: number,
): EffectivePageLayout {
  const base: PageLayout = pageLayout ?? {};
  let columns = base.columns;
  let gap = base.gap;

  const breakpoints = base.breakpoints;
  if (breakpoints && breakpoints.length > 0 && containerWidthPx !== undefined) {
    const sorted = [...breakpoints].sort((a, b) => a.minWidth - b.minWidth);
    let matched: (typeof sorted)[number] | undefined;
    for (const bp of sorted) {
      if (containerWidthPx >= bp.minWidth) {
        matched = bp;
      }
    }
    if (matched) {
      if (matched.columns !== undefined) {
        columns = matched.columns;
      }
      if (matched.gap !== undefined) {
        gap = matched.gap;
      }
    }
  }

  const gapCss = formatLayoutGap(gap);
  const effectiveColumns = columns ?? LEGACY_DEFAULT_PAGE_COLUMNS;

  return {
    mode: "fixed-columns",
    columns: effectiveColumns,
    gapCss,
    gridTemplateColumns: `repeat(${effectiveColumns}, minmax(0, 1fr))`,
  };
}

/**
 * 是否对该组件应用 1.0 整行回退（宽图表/地图等）。
 *
 * @param comp - Schema 组件
 */
export function usesLegacyFullWidthRow(comp: UISchemaComponent): boolean {
  if (comp.layout && (comp.layout.columnSpan !== undefined || comp.layout.rowSpan !== undefined)) {
    return false;
  }
  return fullWidthComponentTypes.has(comp.type);
}

/**
 * 解析单组件栅格占位。
 *
 * @param comp - Schema 组件
 * @param page - 已解析的页面栅格
 */
export function resolveComponentLayoutItem(
  comp: UISchemaComponent,
  page: EffectivePageLayout,
): ResolvedComponentLayoutItem {
  const layout: ComponentLayout | undefined = comp.layout;
  const layoutErrors: string[] = [];
  const layoutWarnings: string[] = [];
  const style: Record<string, string> = {};

  const legacyFullRow = usesLegacyFullWidthRow(comp);

  if (legacyFullRow) {
    style.gridColumn = "1 / -1";
  } else if (layout?.columnSpan !== undefined) {
    const maxCols = page.mode === "fixed-columns" ? (page.columns ?? 1) : 24;
    let span = layout.columnSpan;
    if (span < 1) {
      layoutErrors.push(
        `组件 ${comp.id}: layout.columnSpan 须 ≥ 1（当前 ${layout.columnSpan}）`,
      );
      span = 1;
    }
    if (page.mode === "fixed-columns" && span > maxCols) {
      layoutWarnings.push(
        `组件 ${comp.id}: layout.columnSpan (${layout.columnSpan}) 超过当前列数 ${maxCols}，已钳制为 ${maxCols}`,
      );
      span = maxCols;
    }
    if (page.mode === "auto-fit" && span > 1) {
      style.gridColumn = `span ${span}`;
    } else if (page.mode === "fixed-columns") {
      style.gridColumn = `span ${span}`;
    }
  }

  if (layout?.rowSpan !== undefined) {
    if (layout.rowSpan < 1) {
      layoutErrors.push(
        `组件 ${comp.id}: layout.rowSpan 须 ≥ 1（当前 ${layout.rowSpan}）`,
      );
    } else {
      style.gridRow = `span ${layout.rowSpan}`;
    }
  }

  const minH = formatMinHeight(layout?.minHeight);
  if (minH) {
    style.minHeight = minH;
  }

  return {
    componentId: comp.id,
    style,
    legacyFullRow,
    layoutErrors,
    layoutWarnings,
  };
}

/**
 * Layout Resolver：将 UI Schema 归一化为统一布局模型，供 Renderer 消费。
 *
 * @param schema - 已通过结构校验的 UI Schema
 * @param containerWidthPx - 预览容器宽度（优先于 window）；未传时不断点匹配
 */
export function resolveSchemaLayout(
  schema: UISchema,
  containerWidthPx?: number,
): ResolvedSchemaLayout {
  const pageErrors = collectPageLayoutValidationErrors(schema.layout);
  const page = resolveEffectivePageLayout(schema.layout, containerWidthPx);

  const itemsById: Record<string, ResolvedComponentLayoutItem> = {};
  const chartTypes = new Set(["bar-chart", "pie-chart", "line-chart"]);
  for (const [index, comp] of schema.components.entries()) {
    const semanticErrors = collectComponentLayoutValidationErrors(comp, schema.layout);
    const item = resolveComponentLayoutItem(comp, page);
    const previous = schema.components[index - 1];
    const crossesMetricChartBoundary = previous && (
      (previous.type === "metric-card" && chartTypes.has(comp.type)) ||
      (chartTypes.has(previous.type) && comp.type === "metric-card")
    );
    // 每组指标和图表从新行开始，同时保留组件原有的列跨度。
    if (crossesMetricChartBoundary && !item.legacyFullRow) {
      const span = Math.min(comp.layout?.columnSpan ?? 1, page.columns ?? 24);
      if (span < (page.columns ?? 24)) {
        item.style.gridColumn = `1 / span ${span}`;
      }
    }
    item.layoutErrors.push(...semanticErrors);
    itemsById[comp.id] = item;
  }

  return { page, itemsById, pageErrors };
}
