/**
 * EventEngine：事件处理引擎。
 */
import { resolveAction } from "@/runtime/ActionRegistry";
import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";

/**
 * Schema 中单条事件绑定配置。
 */
export interface SchemaEventBinding {
  action: string;
  args?: Record<string, unknown>;
}

/**
 * EventEngine 处理结果。
 */
export interface EventHandleResult {
  success: boolean;
  errors: string[];
}

/** 允许的 $event 引用形式（禁止任意表达式） */
export const ALLOWED_EVENT_ARG_REFS = new Set([
  "$event",
  "$event.category",
  "$event.id",
  "$event.time",
  "$event.speed",
  "$event.regionId",
  "$event.nodeId",
  "$event.label",
  "$event.type",
  "$event.edgeId",
  "$event.source",
  "$event.target",
]);

/**
 * 将 args 中的 $event 引用解析为实际值。
 *
 * @param raw - Schema 中的参数值
 * @param eventPayload - 组件 emit 的载荷
 */
export function resolveEventArgValue(
  raw: unknown,
  eventPayload: unknown,
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (typeof raw !== "string" || !raw.startsWith("$event")) {
    return { ok: true, value: raw };
  }

  if (!ALLOWED_EVENT_ARG_REFS.has(raw)) {
    return { ok: false, error: `不支持的 $event 引用: ${raw}` };
  }

  if (raw === "$event") {
    return { ok: true, value: eventPayload };
  }

  const field = raw.slice("$event.".length);
  if (eventPayload === null || typeof eventPayload !== "object") {
    return { ok: true, value: undefined };
  }
  return { ok: true, value: (eventPayload as Record<string, unknown>)[field] };
}

/**
 * 解析并校验 Action 入参。
 */
function buildActionParams(
  args: Record<string, unknown> | undefined,
  eventPayload: unknown,
): { ok: true; params: Record<string, unknown> } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const params: Record<string, unknown> = {};

  if (!args || Object.keys(args).length === 0) {
    return { ok: true, params };
  }

  for (const [key, raw] of Object.entries(args)) {
    const resolved = resolveEventArgValue(raw, eventPayload);
    if (!resolved.ok) {
      errors.push(resolved.error);
      continue;
    }
    params[key] = resolved.value;
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, params };
}

/**
 * 对单个 UISchemaComponent 实例分发事件（Report 嵌入组件复用此入口）。
 *
 * @param component - 组件实例（含 events 配置）
 * @param eventName - 事件名（如 category-click）
 * @param payload - 组件 emit 载荷
 */
export function handleComponentInstanceEvent(
  component: UISchemaComponent,
  eventName: string,
  payload: unknown,
): EventHandleResult {
  const events = component.events as Record<string, SchemaEventBinding> | undefined;
  if (!events || !events[eventName]) {
    const msg = `[EventEngine] 未配置事件: ${component.id}.${eventName}`;
    console.warn(msg);
    return { success: false, errors: [msg] };
  }

  const binding = events[eventName];
  const actionName = binding.action;
  const action = resolveAction(actionName);
  if (!action) {
    const msg = `[EventEngine] 未注册 Action: ${actionName}`;
    console.error(msg);
    return { success: false, errors: [msg] };
  }

  const built = buildActionParams(binding.args, payload);
  if (!built.ok) {
    built.errors.forEach((e) => console.error(`[EventEngine] ${e}`));
    return { success: false, errors: built.errors };
  }

  const parsed = action.schema.safeParse(built.params);
  if (!parsed.success) {
    const errors = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "args"}: ${issue.message}`,
    );
    errors.forEach((e) => console.error(`[EventEngine] 参数校验失败: ${e}`));
    return { success: false, errors };
  }

  try {
    action.execute(parsed.data);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Action 执行异常";
    console.error(`[EventEngine] ${actionName}: ${msg}`);
    return { success: false, errors: [msg] };
  }

  return { success: true, errors: [] };
}

/**
 * 统一事件入口：按 UI Schema 查找 events 配置并执行 Action。
 *
 * @param schema - 当前 UI Schema
 * @param componentId - 触发事件的组件 id
 * @param eventName - 事件名（如 category-click）
 * @param payload - 组件 emit 载荷
 */
export function handleEvent(
  schema: UISchema,
  componentId: string,
  eventName: string,
  payload: unknown,
): EventHandleResult {
  const component = schema.components.find((c) => c.id === componentId);
  if (!component) {
    const msg = `[EventEngine] 未找到组件: ${componentId}`;
    console.error(msg);
    return { success: false, errors: [msg] };
  }
  return handleComponentInstanceEvent(component, eventName, payload);
}

/**
 * 根据组件 Schema events 生成 v-on 监听器对象。
 *
 * @param schema - 当前 UI Schema
 * @param componentId - 组件 id
 */
/**
 * 为单个 UISchemaComponent 生成 v-on 监听器（Report / 单组件宿主使用）。
 *
 * @param component - 含 events 的组件实例
 */
export function buildComponentInstanceEventListeners(
  component: UISchemaComponent,
): Record<string, (payload: unknown) => void> {
  const events = component.events;
  if (!events) return {};

  const listeners: Record<string, (payload: unknown) => void> = {};
  for (const eventName of Object.keys(events)) {
    listeners[eventName] = (payload: unknown) => {
      handleComponentInstanceEvent(component, eventName, payload);
    };
  }
  return listeners;
}

export function buildSchemaEventListeners(
  schema: UISchema,
  componentId: string,
): Record<string, (payload: unknown) => void> {
  const component = schema.components.find((c) => c.id === componentId);
  if (!component) return {};
  return buildComponentInstanceEventListeners(component);
}