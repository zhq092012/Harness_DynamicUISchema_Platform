<script setup lang="ts">
import {
  Graph,
  type Graph as G6Graph,
  type LayoutOptions,
} from "@antv/g6";
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import {
  fingerprintGraphViewData,
  buildGraphTreeProjection,
  normalizeGraphViewData,
  resolveGraphNodeFill,
} from "@/services/graphViewData";
import { useFullscreenPanel } from "@/composables/useFullscreenPanel";
import {
  buildGraphEdgeClickPayload,
  buildGraphHighlightStates,
  buildGraphNodeClickPayload,
  GRAPH_SEARCH_MAX_DEPTH,
  graphViewG6ElementOptions,
  matchGraphSearchNodeIds,
  resolveG6Layout,
  toG6GraphData,
} from "@/services/graphViewG6";
import { GRAPH_NODE_TYPE_LABELS } from "@/services/graphViewTheme";
import { useTheme } from "@/composables/useTheme";
import type { GraphViewData, GraphViewLayout } from "@/types/graphViewData";

/**
 * node-click 事件载荷。
 */
export interface GraphViewNodeClickPayload {
  nodeId: string;
  label: string;
  type: string;
  data: Record<string, unknown>;
}

/**
 * edge-click 事件载荷。
 */
export interface GraphViewEdgeClickPayload {
  edgeId: string;
  source: string;
  target: string;
  type: string;
  data: Record<string, unknown>;
}

/**
 * GraphView 组件 Props（仅通过 Schema 注入，不直连 DataSource）。
 */
export interface GraphViewProps {
  title?: string;
  height?: number;
  data: GraphViewData | unknown;
  layout?: GraphViewLayout;
  fitView?: boolean;
  showNodeLabels?: boolean;
  showEdgeLabels?: boolean;
  showToolbar?: boolean;
  showLegend?: boolean;
  showInspector?: boolean;
  selectable?: boolean;
  draggable?: boolean;
  zoomable?: boolean;
  selectedNodeId?: string | null;
}

const props = withDefaults(defineProps<GraphViewProps>(), {
  title: "关系图谱",
  height: 480,
  layout: "force",
  fitView: true,
  showNodeLabels: true,
  showEdgeLabels: true,
  showToolbar: true,
  showLegend: true,
  showInspector: true,
  selectable: true,
  draggable: true,
  zoomable: true,
  selectedNodeId: null,
});

const emit = defineEmits<{
  "node-click": [payload: GraphViewNodeClickPayload];
  "edge-click": [payload: GraphViewEdgeClickPayload];
}>();

/** 主题变更：仅重绘 G6 数据样式，不调用 setNode 以免 refreshData 清空画布 */
const { themeRevision } = useTheme();

const panelRoot = ref<HTMLElement | null>(null);
const graphRoot = ref<HTMLDivElement | null>(null);
const graphInstance = shallowRef<G6Graph | null>(null);
const graphStatus = ref<string>("");
const selectedLayout = ref<GraphViewLayout>(props.layout);
const layoutOptions: Array<{ value: GraphViewLayout; label: string }> = [
  { value: "force", label: "力导向" },
  { value: "dagre", label: "Dagre 层级" },
  { value: "compact-box", label: "CompactBox 紧凑树" },
  { value: "dendrogram", label: "Dendrogram 生态树" },
  { value: "mindmap", label: "MindMap 脑图树" },
  { value: "combo-force", label: "Combo 组合力导向" },
  { value: "grid", label: "网格" },
  { value: "circular", label: "环形" },
];
const searchQuery = ref("");
const searchDepth = ref(1);
const localSelectedId = ref<string | null>(null);
const searchLevels = Array.from({ length: GRAPH_SEARCH_MAX_DEPTH }, (_, index) => index + 1);

let resizeObserver: ResizeObserver | null = null;
/** 上次 render 签名，避免 setData 后跳过布局导致节点叠在原点 */
let lastRenderSignature = "";

const { isFullscreen, toggleFullscreen } = useFullscreenPanel(panelRoot, () => {
  void scheduleCanvasResize();
});

/** 全屏时拉高画布，普通模式用 Schema height */
const canvasHeightPx = computed(() => {
  if (isFullscreen.value) {
    return Math.max(360, window.innerHeight - 128);
  }
  return props.height;
});

const normalizedData = computed(() => normalizeGraphViewData(props.data));
const isTreeLayout = computed(() => ["compact-box", "dendrogram", "mindmap"].includes(selectedLayout.value));
const treeProjection = computed(() => buildGraphTreeProjection(normalizedData.value));
const displayedData = computed(() => isTreeLayout.value ? treeProjection.value.data : normalizedData.value);
const layoutNotice = computed(() => {
  if (isTreeLayout.value && treeProjection.value.omittedEdges > 0) return `树布局显示生成树，省略 ${treeProjection.value.omittedEdges} 条交叉关系；切换其他布局可查看完整关系。`;
  if (selectedLayout.value === "combo-force" && !normalizedData.value.combos?.length) return "当前数据没有配置组合，按普通节点展示。";
  return "";
});

const legendEntries = computed(() => {
  const types = new Set<string>();
  for (const node of normalizedData.value.nodes) {
    types.add(node.type ?? "default");
  }
  return [...types].map((type) => ({
    type,
    label: GRAPH_NODE_TYPE_LABELS[type] ?? type,
    color: resolveGraphNodeFill(type === "default" ? undefined : type),
  }));
});

const headerDetail = computed(() => {
  const selected = localSelectedId.value;
  if (!selected) return "";
  const node = inspectorNode.value;
  if (!node) return `选中节点：${selected}`;
  const status =
    node.data && typeof node.data.status === "string"
      ? ` · 状态：${node.data.status}`
      : "";
  return `选中：${node.label}（${selected}）${status}`;
});

/** 高亮计算用的轻量 G6 数据（不参与布局与渲染） */
const highlightSourceData = computed(() => toG6GraphData(displayedData.value, {
  showNodeLabels: false,
  showEdgeLabels: false,
}));

const matchedSearchIds = computed(() =>
  matchGraphSearchNodeIds(highlightSourceData.value, searchQuery.value),
);

const activeStateMap = computed(() => buildGraphHighlightStates(highlightSourceData.value, {
  selectedNodeId: localSelectedId.value,
  searchQuery: searchQuery.value,
  searchDepth: searchDepth.value,
}));

const inspectorNode = computed(() => {
  const selected = localSelectedId.value;
  if (!selected) return null;
  return normalizedData.value.nodes.find((item) => item.id === selected) ?? null;
});

/** 右侧节点信息面板的业务字段列表 */
const inspectorEntries = computed(() => {
  const data = inspectorNode.value?.data;
  if (!data || typeof data !== "object") return [];
  return Object.entries(data).map(([key, value]) => ({
    key,
    value: typeof value === "string"
      ? value
      : value !== null && typeof value === "object"
        ? JSON.stringify(value)
        : String(value ?? ""),
  }));
});

/**
 * 从 G6 事件对象解析元素 id。
 *
 * @param event - G6 事件
 */
function readElementIdFromEvent(event: unknown): string | null {
  if (!event || typeof event !== "object") return null;
  const record = event as Record<string, unknown>;
  const target = record.target;
  if (target && typeof target === "object") {
    const targetRecord = target as Record<string, unknown>;
    if (typeof targetRecord.id === "string") return targetRecord.id;
  }
  if (typeof record.itemId === "string") return record.itemId;
  return null;
}

/**
 * 根据 Props 生成 G6 behaviors 列表。
 */
function buildBehaviorOptions(): string[] {
  const behaviors: string[] = [];
  if (props.zoomable) {
    behaviors.push("zoom-canvas", "scroll-canvas");
  }
  if (props.draggable) {
    behaviors.push("drag-canvas", "drag-element");
  }
  return behaviors;
}

/**
 * 读取当前画布尺寸。
 */
function readCanvasSize(): { width: number; height: number } {
  const el = graphRoot.value;
  return {
    width: el?.clientWidth || 640,
    height: canvasHeightPx.value,
  };
}

/**
 * 构建 render 签名，区分数据与展示选项变更。
 */
function buildRenderSignature(): string {
  return [
    fingerprintGraphViewData(normalizedData.value),
    selectedLayout.value,
    props.showNodeLabels ? "1" : "0",
    props.showEdgeLabels ? "1" : "0",
  ].join("|");
}

/**
 * 将图居中并缩放到视口内。
 */
async function applyViewportFit(): Promise<void> {
  const graph = graphInstance.value;
  if (!graph) return;
  if (props.fitView) {
    await graph.fitView({ when: "always" });
  } else {
    await graph.fitCenter();
  }
}

/**
 * 完整渲染：setData + layout + 视口适配（修复 setData 不 layout 时节点堆叠）。
 *
 * @param force - 是否忽略签名缓存
 */
async function renderGraphViewNow(force = false): Promise<void> {
  const graph = graphInstance.value;
  if (!graph) return;

  const signature = buildRenderSignature();
  if (!force && signature === lastRenderSignature) {
    return;
  }

  const size = readCanvasSize();
  const layout = resolveG6Layout(selectedLayout.value, size) as LayoutOptions;
  const g6Data = toG6GraphData(displayedData.value, {
    showNodeLabels: props.showNodeLabels,
    showEdgeLabels: props.showEdgeLabels,
  }, selectedLayout.value === "combo-force");

  graph.setData(g6Data);
  graph.setLayout(layout);
  await graph.render();
  lastRenderSignature = signature;
  await applyViewportFit();
  await applyHighlightStates(graph, activeStateMap.value);
  graphStatus.value =
    normalizedData.value.nodes.length === 0
      ? "暂无图谱数据"
      : `节点 ${normalizedData.value.nodes.length} · 边 ${normalizedData.value.edges.length}`;
}

let renderQueue = Promise.resolve();
function renderGraphView(force = false): Promise<void> {
  renderQueue = renderQueue.then(() => renderGraphViewNow(force)).catch((error: unknown) => {
    console.error("图谱渲染失败", error);
    graphStatus.value = `图谱渲染失败：${error instanceof Error ? error.message : String(error)}`;
  });
  return renderQueue;
}

let resizeFrame: number | null = null;

/**
 * 防抖：容器尺寸变化时更新 G6 尺寸并重新 fit。
 */
function scheduleCanvasResize(): void {
  if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = null;
    void resizeGraph();
  });
}

/**
 * 创建 G6 实例（仅一次）。
 */
/**
 * 等待图谱容器完成布局，避免 clientWidth 为 0 时初始化。
 */
async function waitForGraphContainerReady(): Promise<void> {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    await nextTick();
    const el = graphRoot.value;
    if (el && el.clientWidth > 0) {
      return;
    }
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
}

async function createGraph(): Promise<void> {
  await waitForGraphContainerReady();
  const container = graphRoot.value;
  if (!container || graphInstance.value) return;

  const width = container.clientWidth || 640;
  const height = canvasHeightPx.value;
  const element = graphViewG6ElementOptions();
  const graph = new Graph({
    container,
    width,
    height,
    /* G6 内置 dark 会覆盖节点填色；外观由 toG6GraphData + CSS Token 控制 */
    theme: "light",
    padding: 24,
    autoFit: "view",
    animation: false,
    data: toG6GraphData(displayedData.value, {
      showNodeLabels: props.showNodeLabels,
      showEdgeLabels: props.showEdgeLabels,
    }, selectedLayout.value === "combo-force"),
    layout: resolveG6Layout(selectedLayout.value, { width, height }) as LayoutOptions,
    behaviors: buildBehaviorOptions(),
    node: element.node,
    edge: element.edge,
  });

  graph.on("node:click", (event: unknown) => {
    const nodeId = readElementIdFromEvent(event);
    if (!nodeId) return;
    const nodeDatum = graph.getNodeData(nodeId);
    const payload = buildGraphNodeClickPayload(
      nodeId,
      nodeDatum?.data as Record<string, unknown> | undefined,
    );
    localSelectedId.value = nodeId;
    if (props.selectable) {
      void applyHighlightStates(graph, activeStateMap.value);
    }
    emit("node-click", payload);
  });

  graph.on("edge:click", (event: unknown) => {
    const edgeId = readElementIdFromEvent(event);
    if (!edgeId) return;
    const edgeDatum = graph.getEdgeData(edgeId);
    if (!edgeDatum) return;
    const source = String(edgeDatum.source ?? "");
    const target = String(edgeDatum.target ?? "");
    const payload = buildGraphEdgeClickPayload(
      edgeId,
      source,
      target,
      edgeDatum.data as Record<string, unknown> | undefined,
    );
    emit("edge-click", payload);
  });

  graph.on("canvas:click", () => {
    localSelectedId.value = null;
    if (props.selectable) {
      void applyHighlightStates(graph, activeStateMap.value);
    }
  });

  graphInstance.value = graph;
  await renderGraphView(true);
}

/**
 * 应用检索与选中状态到 G6 元素。
 *
 * @param graph - G6 实例
 * @param stateMap - 元素状态映射
 */
async function applyHighlightStates(
  graph: G6Graph,
  stateMap: Record<string, string[]>,
): Promise<void> {
  const data = graph.getData();
  const available = new Set([...(data.nodes ?? []), ...(data.edges ?? [])].map(item => item.id));
  const existingStates = Object.fromEntries(Object.entries(stateMap).filter(([id]) => available.has(id)));
  await graph.setElementState(existingStates, false);
}

/**
 * 调整画布尺寸并在窗口变化时居中适配。
 */
async function resizeGraph(): Promise<void> {
  const graph = graphInstance.value;
  const el = graphRoot.value;
  if (!graph || !el) return;
  const width = el.clientWidth || 640;
  const height = canvasHeightPx.value;
  graph.setSize(width, height);
  await applyViewportFit();
}

function zoomIn(): void {
  const graph = graphInstance.value;
  if (!graph) return;
  void graph.zoomBy(1.2);
}

function zoomOut(): void {
  const graph = graphInstance.value;
  if (!graph) return;
  void graph.zoomBy(0.85);
}

function fitView(): void {
  void applyViewportFit();
}

onMounted(async () => {
  await nextTick();
  await createGraph();
  resizeObserver = new ResizeObserver(() => scheduleCanvasResize());
  const el = graphRoot.value;
  if (el) resizeObserver.observe(el);
});

onUnmounted(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  const graph = graphInstance.value;
  if (graph && !graph.destroyed) {
    graph.destroy();
  }
  graphInstance.value = null;
});

watch(normalizedData, () => {
  void renderGraphView();
}, { deep: true });

watch(
  () => props.layout,
  (layout) => { selectedLayout.value = layout; },
);

watch(selectedLayout, () => { void renderGraphView(true); });

watch(
  () => [
    props.showNodeLabels,
    props.showEdgeLabels,
    props.draggable,
    props.zoomable,
  ] as const,
  () => {
    const graph = graphInstance.value;
    if (!graph) return;
    graph.setBehaviors(buildBehaviorOptions());
    void renderGraphView(true);
  },
);

watch(canvasHeightPx, async () => {
  await nextTick();
  scheduleCanvasResize();
});

watch(
  () => props.selectedNodeId,
  (selectedNodeId) => {
    localSelectedId.value = selectedNodeId ?? null;
  },
);

watch(activeStateMap, () => {
  const graph = graphInstance.value;
  if (!graph) return;
  void renderQueue.then(() => {
    if (graphInstance.value === graph && !graph.destroyed) return applyHighlightStates(graph, activeStateMap.value);
  });
});

/**
 * 将当前主题的节点/边 state 样式写入 G6 options（不调用 setNode，避免 refreshData 清空画布）。
 *
 * @param graph - G6 实例
 */
function syncGraphElementStateFromTheme(graph: G6Graph): void {
  const elementOpts = graphViewG6ElementOptions();
  const options = graph.getOptions();
  options.node = { ...(options.node as object), ...elementOpts.node };
  options.edge = { ...(options.edge as object), ...elementOpts.edge };
}

/**
 * 监听主题变更代次。
 * 回调不返回清理函数。
 * 作用：刷新 G6 节点/边标签与画布配色，保留选中与布局状态。
 */
watch(
  () => themeRevision.value,
  () => {
    const graph = graphInstance.value;
    if (!graph) return;
    syncGraphElementStateFromTheme(graph);
    lastRenderSignature = "";
    void renderGraphView(true);
  },
);

watch(
  () => props.fitView,
  (fitViewEnabled) => {
    if (!fitViewEnabled) return;
    void applyViewportFit();
  },
);
</script>

<template>
  <article
    ref="panelRoot"
    class="graph-view"
    :class="{ 'graph-view--fullscreen': isFullscreen }"
  >
    <header class="graph-view__header">
      <h3 class="graph-view__title">{{ title }}</h3>
      <p v-if="headerDetail || graphStatus" class="graph-view__status" role="status">
        {{ headerDetail || graphStatus }}
      </p>
      <button
        type="button"
        class="graph-view__fullscreen-btn"
        :aria-pressed="isFullscreen"
        @click="toggleFullscreen"
      >
        {{ isFullscreen ? "退出全屏" : "全屏" }}
      </button>
    </header>

    <div class="graph-view__layout-bar">
      <label>图谱布局
      <select v-model="selectedLayout" aria-label="图谱布局">
        <option v-if="selectedLayout === 'hierarchy'" value="hierarchy">Dagre 层级</option>
        <option v-for="option in layoutOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      </label>
      <span v-if="layoutNotice" class="graph-view__layout-notice" role="status">{{ layoutNotice }}</span>
    </div>

    <div class="graph-view__body">
      <ul v-if="showLegend && legendEntries.length > 0" class="graph-view__legend">
        <li
          v-for="entry in legendEntries"
          :key="entry.type"
          class="graph-view__legend-item"
        >
          <span
            class="graph-view__legend-swatch"
            :style="{ backgroundColor: entry.color }"
          />
          {{ entry.label }}
        </li>
      </ul>

      <div class="graph-view__canvas-wrap">
        <div
          ref="graphRoot"
          class="graph-view__canvas"
          :style="{ height: `${canvasHeightPx}px` }"
          role="application"
          :aria-label="`${title} 关系图谱`"
        />
        <div v-if="showToolbar" class="graph-view__toolbar" role="toolbar">
          <label class="graph-view__search">
            <input
              v-model="searchQuery"
              type="search"
              placeholder="检索节点名称 / ID"
              aria-label="检索图谱节点"
            />
          </label>
          <label class="graph-view__depth">
            深度
            <select v-model.number="searchDepth" aria-label="检索深度">
              <option v-for="level in searchLevels" :key="level" :value="level">{{ level }} 层</option>
            </select>
          </label>
          <span v-if="searchQuery.trim()" class="graph-view__search-count">
            匹配 {{ matchedSearchIds.length }}
          </span>
          <button
            v-if="searchQuery.trim()"
            type="button"
            class="graph-view__tool-btn"
            @click="searchQuery = ''"
          >清除</button>
        </div>
        <div v-if="showToolbar" class="graph-view__zoom-bar" role="toolbar">
          <button type="button" class="graph-view__tool-btn" @click="zoomIn">放大</button>
          <button type="button" class="graph-view__tool-btn" @click="zoomOut">缩小</button>
          <button type="button" class="graph-view__tool-btn" @click="fitView">适应</button>
        </div>
      </div>

      <aside
        v-if="showInspector && inspectorNode"
        class="graph-view__inspector"
        aria-label="节点信息"
      >
        <header class="graph-view__inspector-head">
          <h4>节点信息</h4>
          <button
            type="button"
            class="graph-view__inspector-close"
            aria-label="关闭节点信息"
            @click="localSelectedId = null"
          >×</button>
        </header>
        <dl class="graph-view__inspector-list">
          <div class="graph-view__inspector-row">
            <dt>名称</dt><dd>{{ inspectorNode.label }}</dd>
          </div>
          <div class="graph-view__inspector-row">
            <dt>ID</dt><dd class="graph-view__inspector-mono">{{ inspectorNode.id }}</dd>
          </div>
          <div class="graph-view__inspector-row">
            <dt>类型</dt>
            <dd>{{ GRAPH_NODE_TYPE_LABELS[inspectorNode.type ?? ""] ?? inspectorNode.type ?? "默认" }}</dd>
          </div>
          <div
            v-for="entry in inspectorEntries"
            :key="entry.key"
            class="graph-view__inspector-row"
          >
            <dt>{{ entry.key }}</dt><dd>{{ entry.value }}</dd>
          </div>
        </dl>
      </aside>
    </div>
  </article>
</template>

<style scoped>
.graph-view__layout-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 10px 0; color: var(--color-text-secondary); font-size: 12px; }
.graph-view__layout-bar select { max-width: 100%; padding: 5px 8px; border: 1px solid var(--color-border-strong); border-radius: 6px; color: var(--color-text-primary); background: var(--color-surface); }
.graph-view__layout-notice { color: var(--color-text-muted); }
.graph-view {
  width: 100%;
  min-width: 0;
  background: var(--color-surface);
  border-radius: var(--radius-lg);
  padding: var(--space-3) var(--space-3) var(--space-2);
  box-shadow: var(--shadow-sm);
  box-sizing: border-box;
  border: 1px solid var(--color-border-subtle);
  color: var(--color-text-primary);
}

.graph-view--fullscreen {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 16px;
  box-sizing: border-box;
  background: var(--color-surface);
}

.graph-view--fullscreen .graph-view__body {
  flex: 1;
  min-height: 0;
}

.graph-view--fullscreen .graph-view__canvas-wrap {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.graph-view--fullscreen .graph-view__canvas {
  flex: 1;
  min-height: 0;
}

.graph-view__header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 16px;
  margin-bottom: 8px;
}

.graph-view__fullscreen-btn {
  margin-left: auto;
  font-size: 12px;
  line-height: 20px;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-primary);
  cursor: pointer;
}

.graph-view__fullscreen-btn:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.graph-view__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 22px;
  color: var(--color-text-primary);
}

.graph-view__status {
  margin: 0;
  font-size: 12px;
  line-height: 20px;
  color: var(--color-text-muted);
}

.graph-view__body {
  display: flex;
  gap: 12px;
  align-items: stretch;
}

.graph-view__legend {
  list-style: none;
  margin: 0;
  padding: 8px 10px;
  min-width: 92px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  font-size: 12px;
  line-height: 20px;
  color: var(--color-text-secondary);
  background: var(--color-surface-muted);
  align-self: flex-start;
}

.graph-view__legend-item {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
}

.graph-view__legend-item:last-child {
  margin-bottom: 0;
}

.graph-view__legend-swatch {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  flex-shrink: 0;
}

.graph-view__canvas-wrap {
  position: relative;
  flex: 1;
  min-width: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--graph-canvas-bg);
}

.graph-view__canvas {
  width: 100%;
}

.graph-view__toolbar,
.graph-view__zoom-bar {
  position: absolute;
  top: 8px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.graph-view__toolbar {
  left: 8px;
  max-width: calc(100% - 150px);
}

.graph-view__zoom-bar {
  right: 8px;
}

.graph-view__search input,
.graph-view__depth select {
  font-size: 12px;
  line-height: 20px;
  height: 24px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-primary);
  box-shadow: var(--shadow-sm);
  box-sizing: border-box;
}

.graph-view__search input {
  width: 176px;
}

.graph-view__depth {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--color-text-secondary);
}

.graph-view__depth select {
  width: 64px;
}

.graph-view__search-count {
  font-size: 12px;
  color: var(--color-primary);
  white-space: nowrap;
}

.graph-view__tool-btn {
  font-size: 12px;
  line-height: 20px;
  padding: 0 7px;
  height: 24px;
  border-radius: 6px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface);
  color: var(--color-text-primary);
  cursor: pointer;
  box-shadow: var(--shadow-sm);
}

.graph-view__tool-btn:hover {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.graph-view__inspector {
  width: 220px;
  flex-shrink: 0;
  align-self: flex-start;
  max-height: 100%;
  overflow: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-muted);
  font-size: 12px;
  color: var(--color-text-primary);
}

.graph-view__inspector-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid var(--color-border);
}

.graph-view__inspector-head h4 {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
}

.graph-view__inspector-close {
  border: 0;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 16px;
  line-height: 16px;
  cursor: pointer;
  padding: 0 2px;
}

.graph-view__inspector-close:hover {
  color: var(--color-primary);
}

.graph-view__inspector-list {
  margin: 0;
  padding: 6px 10px 8px;
}

.graph-view__inspector-row {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr);
  gap: 6px;
  padding: 4px 0;
  border-bottom: 1px solid var(--color-border-subtle);
}

.graph-view__inspector-row:last-child {
  border-bottom: 0;
}

.graph-view__inspector-row dt {
  color: var(--color-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.graph-view__inspector-row dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.graph-view__inspector-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
}
</style>
