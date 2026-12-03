/**
 * Harness 契约：组件 Prop Manifest 字段。
 */
export interface ComponentPropManifest {
  type: string;
  required: boolean;
  description?: string;
  bindable: boolean;
  enum?: string[];
  /** 数组元素结构说明（如 columns、data） */
  items?: Record<string, unknown>;
}

/**
 * 组件 emit 事件 Manifest。
 */
export interface ComponentEventManifest {
  description?: string;
  /** 事件载荷字段说明 */
  payload: Record<string, string>;
}

/**
 * 完整组件 Manifest（HTTP API + SchemaValidator 共用）。
 */
export interface ComponentTypeManifest {
  type: string;
  name: string;
  description: string;
  props: Record<string, ComponentPropManifest>;
  events: Record<string, ComponentEventManifest>;
  examples: Record<string, unknown>[];
}

/**
 * DataSource 字段 Manifest。
 */
export interface DataSourceFieldManifest {
  path: string;
  type: string;
  description: string;
  bindable: boolean;
}

/**
 * DataSource Manifest 条目。
 */
export interface DataSourceManifestEntry {
  id: string;
  name: string;
  description: string;
  fields: DataSourceFieldManifest[];
}

/**
 * Action 参数 Manifest。
 */
export interface ActionParamManifest {
  type: string;
  required: boolean;
  description?: string;
}

/**
 * Action Manifest 条目。
 */
export interface ActionManifestEntry {
  name: string;
  description: string;
  params: Record<string, ActionParamManifest>;
}