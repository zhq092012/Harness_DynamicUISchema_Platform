import type { SchemaOperation } from "@/schema/schemaOperation";
import type { UISchema, UISchemaComponent } from "@/schema/uiSchema";

/**
 * 在 baseline 深拷贝上应用授权操作。
 *
 * @param baseline - 基准 Schema
 * @param operations - 授权操作列表
 */
export function applySchemaOperations(
  baseline: UISchema,
  operations: SchemaOperation[],
): UISchema {
  const schema = JSON.parse(JSON.stringify(baseline)) as UISchema;

  for (const operation of operations) {
    if (operation.type === "REMOVE") {
      if (operation.removeComponentType) {
        schema.components = schema.components.filter(
          (component) => component.type !== operation.removeComponentType,
        );
      } else if (operation.targetId) {
        schema.components = schema.components.filter(
          (component) => component.id !== operation.targetId,
        );
      }
      continue;
    }

    if (operation.type === "UPDATE") {
      const target = schema.components.find((component) => component.id === operation.targetId);
      if (!target) {
        continue;
      }
      if (operation.changes.props) {
        target.props = { ...target.props, ...operation.changes.props };
      }
      if (operation.changes.bindings) {
        target.bindings = { ...(target.bindings ?? {}), ...operation.changes.bindings };
      }
      if (operation.changes.events) {
        target.events = { ...(target.events ?? {}), ...operation.changes.events };
      }
      continue;
    }

    if (operation.type === "ADD") {
      const list = [...schema.components];
      const component = JSON.parse(JSON.stringify(operation.component)) as UISchemaComponent;
      if (operation.insertAfterId) {
        const index = list.findIndex((item) => item.id === operation.insertAfterId);
        if (index >= 0) {
          list.splice(index + 1, 0, component);
        } else {
          list.push(component);
        }
      } else if (operation.insertBeforeId) {
        const index = list.findIndex((item) => item.id === operation.insertBeforeId);
        if (index >= 0) {
          list.splice(index, 0, component);
        } else {
          list.push(component);
        }
      } else {
        list.push(component);
      }
      schema.components = list;
      continue;
    }

    if (operation.type === "LINK") {
      const source = schema.components.find((component) => component.id === operation.sourceId);
      if (source && operation.events) {
        source.events = JSON.parse(JSON.stringify(operation.events));
      }
    }
  }

  return schema;
}