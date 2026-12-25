/** 步骤面板的编排依赖、关联高亮与输入候选计算（供云图 5 步演示复用）。 */

export interface StepLike {
  step_id: string;
  name: string;
  requires?: readonly string[];
  outputs?: readonly string[];
  status?: string;
}

export interface StepEdge {
  id: string;
  from: string;
  to: string;
  label: string;
}

export interface StepOrchestration {
  nodes: readonly StepLike[];
  edges: StepEdge[];
}

export interface StepHighlight {
  nodes: Set<string>;
  edges: Set<string>;
}

export interface StepInputCandidate {
  key: string;
  from: string;
}

/** 根据上游 outputs 与下游 requires 推导步骤间依赖边。 */
export function buildStepOrchestration(steps: readonly StepLike[]): StepOrchestration {
  const owner = new Map<string, string>();
  for (const step of steps) {
    for (const key of step.outputs ?? []) owner.set(key, step.step_id);
  }
  const edges: StepEdge[] = [];
  const seen = new Set<string>();
  for (const step of steps) {
    for (const key of step.requires ?? []) {
      const from = owner.get(key);
      if (!from || from === step.step_id) continue;
      const id = `${from}-${step.step_id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      edges.push({ id, from, to: step.step_id, label: key });
    }
  }
  return { nodes: steps, edges };
}

/** 选中步骤时，高亮其直接上级、直接下级及相连边。 */
export function highlightStepOrchestration(graph: StepOrchestration, selectedId: string): StepHighlight {
  if (!selectedId) {
    return {
      nodes: new Set(graph.nodes.map(node => node.step_id)),
      edges: new Set(graph.edges.map(edge => edge.id)),
    };
  }
  const nodes = new Set<string>([selectedId]);
  const edges = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.to === selectedId) {
      nodes.add(edge.from);
      edges.add(edge.id);
    } else if (edge.from === selectedId) {
      nodes.add(edge.to);
      edges.add(edge.id);
    }
  }
  return { nodes, edges };
}

/** 返回某步骤可选择的执行输入及其来源步骤名称。 */
export function inputCandidatesForStep(steps: readonly StepLike[], stepId: string): StepInputCandidate[] {
  const step = steps.find(item => item.step_id === stepId);
  if (!step) return [];
  const owner = new Map<string, string>();
  for (const item of steps) {
    for (const key of item.outputs ?? []) owner.set(key, item.name);
  }
  return (step.requires ?? []).map(key => ({ key, from: owner.get(key) || "案例输入" }));
}
