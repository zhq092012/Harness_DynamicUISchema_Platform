import { z } from "zod";

/**
 * 页面栅格在某一视口宽度下生效的列数与间距覆盖项。
 */
export const pageLayoutBreakpointSchema = z.object({
  /** 预览容器宽度 ≥ 该值（px）时应用本断点配置 */
  minWidth: z.number().int().positive("layout.breakpoints.minWidth 须为正整数"),
  /** 该断点下的栅格列数（1–24） */
  columns: z.number().int().min(1).max(24).optional(),
  /** 该断点下的网格间距，数字表示 px */
  gap: z.union([z.number().nonnegative(), z.string().min(1)]).optional(),
});

/**
 * Schema 根级页面布局：栅格列数、间距与响应式断点（均可选）。
 */
export const pageLayoutSchema = z.object({
  /** 默认栅格列数（1–24）；未设置且无断点命中时回退自动布局 */
  columns: z.number().int().min(1).max(24).optional(),
  /** 网格间距；数字表示 px */
  gap: z.union([z.number().nonnegative(), z.string().min(1)]).optional(),
  /** 按 minWidth 升序配置；Resolver 取容器宽度满足的「最大 minWidth」条目 */
  breakpoints: z.array(pageLayoutBreakpointSchema).optional(),
});

/**
 * 单个组件在页面栅格中的占位与尺寸（可选）。
 */
export const componentLayoutSchema = z.object({
  /** 横跨列数（1–24）；超过当前有效列数时 Resolver 会钳制并记录校验信息 */
  columnSpan: z.number().int().min(1).max(24).optional(),
  /** 纵跨行数（≥1） */
  rowSpan: z.number().int().min(1).max(24).optional(),
  /** 栅格单元最小高度；数字表示 px */
  minHeight: z.union([z.number().nonnegative(), z.string().min(1)]).optional(),
});

export type PageLayoutBreakpoint = z.infer<typeof pageLayoutBreakpointSchema>;
export type PageLayout = z.infer<typeof pageLayoutSchema>;
export type ComponentLayout = z.infer<typeof componentLayoutSchema>;