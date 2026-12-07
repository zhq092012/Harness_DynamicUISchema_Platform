import type { PageLayout } from "@/schema/layoutSchema";

/** 布局语义校验所需的最小组件形状（避免 layoutValidation ↔ uiSchema 循环依赖）。 */
export interface LayoutValidationComponentShape {
  /** 组件实例 id */
  id: string;
  /** 组件栅格占位 */
  layout?: {
    columnSpan?: number;
    rowSpan?: number;
    minHeight?: number | string;
  };
}

/** 布局语义校验所需的最小 Schema 形状 */
export interface LayoutValidationSchemaShape {
  /** 页面级 layout */
  layout?: PageLayout;
  /** 页面组件列表 */
  components: LayoutValidationComponentShape[];
}

/**
 * 校验页面 layout 配置（结构已在 Zod 通过后的语义校验）。
 *
 * @param pageLayout - 根 layout
 * @param pathPrefix - 错误路径前缀
 */
export function collectPageLayoutValidationErrors(
  pageLayout: PageLayout | undefined,
  pathPrefix = "layout",
): string[] {
  if (!pageLayout) return [];
  const errors: string[] = [];
  const bps = pageLayout.breakpoints;
  if (!bps || bps.length === 0) return errors;

  const seen = new Set<number>();
  for (let i = 0; i < bps.length; i++) {
    const bp = bps[i];
    const bpPath = `${pathPrefix}.breakpoints[${i}]`;
    if (seen.has(bp.minWidth)) {
      errors.push(`${bpPath}.minWidth: 断点 minWidth ${bp.minWidth} 重复`);
    }
    seen.add(bp.minWidth);
    if (bp.columns !== undefined && (bp.columns < 1 || bp.columns > 24)) {
      errors.push(`${bpPath}.columns: 须在 1–24 之间`);
    }
  }
  return errors;
}

/**
 * 校验组件 layout 与当前页面列数的关系。
 *
 * @param comp - 组件
 * @param pageLayout - 根 layout（用于推断默认列数）
 */
export function collectComponentLayoutValidationErrors(
  comp: LayoutValidationComponentShape,
  pageLayout: PageLayout | undefined,
): string[] {
  const layout = comp.layout;
  if (!layout) return [];
  const errors: string[] = [];
  const prefix = `components[id=${comp.id}].layout`;

  if (layout.columnSpan !== undefined) {
    const pageCols = pageLayout?.columns;
    if (pageCols !== undefined && layout.columnSpan > pageCols) {
      errors.push(
        `${prefix}.columnSpan: 不能超过页面 layout.columns（${pageCols}），当前为 ${layout.columnSpan}`,
      );
    }
  }

  return errors;
}

/**
 * 汇总页面与全部组件的布局语义错误（供 parseUiSchema / Repair / 增量提交共用）。
 *
 * @param schema - UI Schema
 */
export function validateUILayoutSemantics(schema: LayoutValidationSchemaShape): string[] {
  const errors = collectPageLayoutValidationErrors(schema.layout);
  for (const comp of schema.components) {
    errors.push(...collectComponentLayoutValidationErrors(comp, schema.layout));
  }
  return errors;
}