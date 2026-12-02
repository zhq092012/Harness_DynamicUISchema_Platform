import type { ComponentSummary } from "@/schema/schemaDiagnostics";
import type { SchemaOperation } from "@/schema/schemaOperation";

/**
 * Repair Engine 诊断；不含完整 Schema 正文。
 */
export interface SchemaRepairDiagnostics {
  baselineComponents: ComponentSummary[];
  agentComponents: ComponentSummary[];
  addedComponentIds: string[];
  removedComponentIds: string[];
  changedComponentIds: string[];
  authorizedOperations: SchemaOperation[];
  appliedOperations: SchemaOperation[];
  rejectedOperations: string[];
  agentUnauthorizedComponentIds: string[];
  preExistingErrors: string[];
  newIntroducedErrors: string[];
  changedComponentErrors: string[];
  manifestErrors: string[];
  datasourceErrors: string[];
  actionErrors: string[];
  repairApplied: boolean;
  repairStrategy?: string;
  repairWarnings: string[];
  toolCalls?: number;
  toolCallWarning?: string;
  currentSchemaEmbeddedInGoal?: boolean;
  /** Agent 原始输出是否与 baseline 增量一致且无需修补 */
  agentOutputAcceptedAsIs: boolean;
}

export function createEmptyRepairDiagnostics(): SchemaRepairDiagnostics {
  return {
    baselineComponents: [],
    agentComponents: [],
    addedComponentIds: [],
    removedComponentIds: [],
    changedComponentIds: [],
    authorizedOperations: [],
    appliedOperations: [],
    rejectedOperations: [],
    agentUnauthorizedComponentIds: [],
    preExistingErrors: [],
    newIntroducedErrors: [],
    changedComponentErrors: [],
    manifestErrors: [],
    datasourceErrors: [],
    actionErrors: [],
    repairApplied: false,
    repairWarnings: [],
    agentOutputAcceptedAsIs: false,
  };
}