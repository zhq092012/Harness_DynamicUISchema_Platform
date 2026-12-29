/** 7310 本地流程演示的交互类型（仅 VITE_CLOUDMAP_LOCAL_DEMO=1 时使用）。 */
import type { CloudMapPresentation } from "../../shared/cloudMapPresentation";

export interface LocalFlowTaskView {
  id: string;
  stage: number;
  index: number;
  name: string;
  inputs: string[];
  outputs: string[];
  depends: string[];
  kind: "normal" | "conflict" | "blue-doc" | "red-doc" | "conclusions";
  outputKey: string;
}

export interface LocalFlowStageView {
  step_id: string;
  name: string;
  calls: number;
  outputs: string[];
  requires: string[];
  tasks: LocalFlowTaskView[];
  status?: string;
}

export interface LocalConflictView {
  id: string;
  title: string;
  level: "高" | "中" | "低";
  parties: string;
  description: string;
  suggestion: string;
  auto: boolean;
}

export interface LocalConclusionView {
  id: string;
  chapter: number;
  chapterTitle: string;
  sourceTask: string;
  text: string;
}

export interface LocalFlowCatalog {
  steps: LocalFlowStageView[];
  conclusions: LocalConclusionView[];
  conflicts: Record<string, LocalConflictView[]>;
}

export interface LocalFlowState {
  runId: string;
  resolvedConflicts: Record<string, string[]>;
  selectedConclusions: string[];
  chaptersWritten: boolean;
  conclusions: LocalConclusionView[];
  conflicts: Record<string, LocalConflictView[]>;
  bluePlan: string;
  redPlan: string;
}

export interface LocalFlowPresentation {
  markdown: string;
  presentation: CloudMapPresentation;
}
