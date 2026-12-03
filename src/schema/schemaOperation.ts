import type { UISchemaComponent } from "@/schema/uiSchema";

/**
 * 在基准 Schema 上授权执行的确定性操作。
 * 所有修补必须可表达为本组操作的组合，并仍走 Manifest 校验。
 */

/** 新增完整组件实例。 */
export interface SchemaOperationAdd {
  type: "ADD";
  /** 新组件完整定义 */
  component: UISchemaComponent;
  /** 插入位置：在指定 id 之后；缺省则追加 */
  insertAfterId?: string;
  /** 插入位置：在指定 id 之前；与 insertAfterId 互斥优先 after */
  insertBeforeId?: string;
}

/** 删除组件。 */
export interface SchemaOperationRemove {
  type: "REMOVE";
  /** 按 id 删除；与 removeComponentType 二选一 */
  targetId?: string;
  /** 删除该 type 的全部实例（如所有 pie-chart） */
  removeComponentType?: string;
}

/** 修改已有组件的静态字段子集。 */
export interface SchemaOperationUpdate {
  type: "UPDATE";
  /** 目标组件 id */
  targetId: string;
  changes: {
    /** 合并到 props */
    props?: Record<string, unknown>;
    /** 合并到 bindings */
    bindings?: Record<string, { source: string; path: string }>;
    /** 合并到 events */
    events?: UISchemaComponent["events"];
  };
}

/** 恢复组件间交互（以 events 快照表达）。 */
export interface SchemaOperationLink {
  type: "LINK";
  /** 配置事件的组件 id */
  sourceId: string;
  events: UISchemaComponent["events"];
}

export type SchemaOperation =
  | SchemaOperationAdd
  | SchemaOperationRemove
  | SchemaOperationUpdate
  | SchemaOperationLink;

/** 用户本轮授权的操作计划。 */
export interface AuthorizedOperationPlan {
  /** 意图标签，供诊断 */
  intent: string;
  /** 允许执行的操作 */
  operations: SchemaOperation[];
  /** 无法生成计划时的原因 */
  errors?: string[];
}