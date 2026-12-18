/**
 * 把 deep-analysis SDK 返回的蓝方 / 红方方案嵌套进云图现有文书模板。
 *
 * 蓝方与红方方案均为 27 章（第 0–18 章 + 附录 A–H），与 buildDemoDocument
 * 生成的 19 章 + 8 附录一一对应；这里保留模板的元信息、摘要、版本表和表格，
 * 把 SDK 正文作为段落块追加到同号章节，再用既有 DOCX 导出器下载。
 */
import type { ReportDocument } from "@/schema/reportSchema";
import { buildDemoDocument } from "@/cloudmap/cloudMapDemoDocuments";
import { demoAnomalies, type DemoArtifact } from "@/cloudmap/cloudMapDemo";
import type { DemoQuerySnapshot } from "@/cloudmap/cloudMapDemoPreparation";

/** SDK 返回的章节。 */
export interface SdkPlanChapter {
  /** 第 0–18 章 / 附录 A–H 的索引键。 */
  key: string;
  /** SDK 原标题。 */
  title: string;
  /** 去掉标题行后的正文。 */
  body: string[];
}

/** SDK 文书输入。 */
export interface SdkPlanDocumentInput {
  /** 蓝方或红方。 */
  kind: "blue" | "red";
  /** deliverables.blue_plan / red_plan 原文。 */
  plan: string;
  /** 批次 id，写入报告编号。 */
  runId: string;
  /** 案例名（preset.case_name）。 */
  caseName?: string;
  /** 现有云图查询快照，用于模板中的战场/主题表。 */
  query?: DemoQuerySnapshot;
  /** 已有产物，用于保留版本链；缺少时生成 SDK 占位版本。 */
  artifacts?: readonly DemoArtifact[];
  /** 本次异常 ID。 */
  anomalyIds?: readonly string[];
}

/** SDK 综合评估输入。 */
export interface SdkAssessmentDocumentInput {
  /** deliverables.assessment。 */
  assessment: Record<string, string>;
  runId: string;
  caseName?: string;
  query?: DemoQuerySnapshot;
  artifacts?: readonly DemoArtifact[];
  anomalyIds?: readonly string[];
}

const CHAPTER_COUNT = 19;

/**
 * 按 Markdown 二级标题拆分 SDK 文书。无标题时整篇作为第 0 章。
 */
export function parseSdkPlanChapters(plan: string): SdkPlanChapter[] {
  const chapters: Array<{ heading: string; body: string[] }> = [];
  let current: { heading: string; body: string[] } | null = null;
  for (const raw of String(plan ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      current = { heading: heading[1].trim(), body: [] };
      chapters.push(current);
      continue;
    }
    if (!line) continue;
    if (!current) {
      current = { heading: "第 0 章 · 方案正文", body: [] };
      chapters.push(current);
    }
    current.body.push(raw.replace(/^#{1,6}\s*/, ""));
  }
  let loose = 0;
  return chapters.map((chapter) => ({
    key: chapterKey(chapter.heading, loose++),
    title: chapter.heading,
    body: chapter.body,
  }));
}

/**
 * 从 SDK 章节标题解析模板索引键。
 * @param heading - SDK 的章节标题
 * @param fallback - 无法识别时的顺序
 */
function chapterKey(heading: string, fallback: number): string {
  const numbered = /第\s*(\d+)\s*章/.exec(heading);
  if (numbered) {
    const value = Number(numbered[1]);
    return String(value >= 0 && value < CHAPTER_COUNT ? value : Math.max(0, fallback % CHAPTER_COUNT));
  }
  const appendix = /附录\s*([A-H])/i.exec(heading);
  if (appendix) return appendix[1].toUpperCase();
  return String(Math.max(0, fallback % CHAPTER_COUNT));
}

/**
 * 生成一份用于模板拼装的 SDK 占位产物。不写入本地会话。
 */
function sdkArtifact(
  stepId: string,
  stage: number,
  ref: string,
  sourceRefs: string[],
  name: string,
  summary: string,
  anomalyIds: readonly string[],
): DemoArtifact {
  return {
    id: ref,
    type: "sdk-step",
    name,
    anomaly: anomalyIds.length ? anomalyIds.join(",") : demoAnomalies.map((item) => item.id).join(","),
    summary,
    status: "已完成",
    level: "deep-analysis",
    fields: [["来源", `deep-analysis SDK · ${stepId}`]],
    children: [],
    gap: "无",
    source: `deep-analysis SDK · ${stepId}`,
    stage,
    version: 1,
    ref,
    // 无上游时留空；不能回退为 [ref]，否则 buildDemoDocument 沿 sourceRefs
    // 遍历版本链时会回到自身形成环（表现为预览方案栈溢出）。
    sourceRefs: [...sourceRefs],
    stale: false,
  };
}

/**
 * 取上游产物，缺失时用 SDK 占位版本补齐模板所需的蓝方版本链。
 */
function withBlueLineage(
  artifacts: readonly DemoArtifact[] | undefined,
  runId: string,
  anomalyIds: readonly string[],
): DemoArtifact[] {
  const list = [...(artifacts ?? [])];
  if (!list.some((item) => item.stage === 4 && !item.stale)) {
    list.push(sdkArtifact("s5_role", 4, `SDK.BLUE.${runId}`, [...anomalyIds],
      "蓝方方案（SDK）", "deep-analysis SDK 返回的蓝方方案正文。", anomalyIds));
  }
  return list;
}

/**
 * 构造蓝方 / 红方文书：先跑现有模板，再把 SDK 章节正文写回同号章节。
 */
export function buildSdkPlanDocument(input: SdkPlanDocumentInput): ReportDocument {
  const { kind, plan, runId, caseName, query, anomalyIds = [] } = input;
  const lineage = withBlueLineage(input.artifacts, runId, anomalyIds);
  const blue = lineage.find((item) => item.stage === 4 && !item.stale)!;
  const stage = kind === "blue" ? 4 : 5;
  const stepId = kind === "blue" ? "blue_chapters" : "red_chapters";
  const ref = `SDK.${kind.toUpperCase()}.${runId}`;
  const artifact = sdkArtifact(stepId, stage, ref, kind === "blue" ? [...anomalyIds] : [blue.ref],
    kind === "blue" ? "蓝方方案（SDK）" : "红方应对方案（SDK）",
    plan.slice(0, 120) || `${kind === "blue" ? "蓝方" : "红方"}方案正文由 SDK 返回。`, anomalyIds);
  const document = buildDemoDocument(artifact, [...lineage, artifact], query);
  const chapters = parseSdkPlanChapters(plan);
  chapterLoop: for (const chapter of chapters) {
    const index = /^[A-H]$/.test(chapter.key)
      ? CHAPTER_COUNT + chapter.key.charCodeAt(0) - 65
      : Number(chapter.key);
    const section = document.sections[index];
    if (!section) continue chapterLoop;
    section.description = `${section.description}（SDK：${chapter.title}）`;
    section.blocks.push({
      id: `${section.id}-sdk-body`,
      type: "paragraph",
      content: chapter.body.join("\n") || `${chapter.title}（SDK 未返回正文）`,
    });
  }
  document.metadata.reportNo = `${ref} · ${runId}`;
  document.metadata.tags = [...(document.metadata.tags ?? []), "deep-analysis-sdk", `run:${runId}`];
  if (caseName) document.metadata.subtitle = `${caseName}｜${document.metadata.subtitle ?? "deep-analysis"}`;
  return document;
}

/**
 * 构造综合评估文书：把 consistency / adversary / summary 嵌套进现有评估模板。
 */
export function buildSdkAssessmentDocument(input: SdkAssessmentDocumentInput): ReportDocument {
  const { assessment, runId, caseName, query, anomalyIds = [] } = input;
  const lineage = withBlueLineage(input.artifacts, runId, anomalyIds);
  const blue = lineage.find((item) => item.stage === 4 && !item.stale)!;
  const ref = `SDK.ASSESS.${runId}`;
  const artifact = sdkArtifact("assess", 6, ref, [blue.ref],
    "综合评估（SDK）", assessment.summary?.slice(0, 120) || "deep-analysis SDK 返回的综合评估。", anomalyIds);
  const document = buildDemoDocument(artifact, [...lineage, artifact], query);
  const blocks: Array<[string, string]> = [
    ["consistency", "门槛与一致性校验"],
    ["adversary", "红蓝对抗推演"],
    ["summary", "总结果 · 链路调度汇总"],
  ];
  for (let index = 0; index < blocks.length; index += 1) {
    const [key, label] = blocks[index];
    const text = assessment[key];
    const section = document.sections[index];
    if (!text || !section) continue;
    section.description = `${section.description}（SDK：${label}）`;
    section.blocks.push({ id: `${section.id}-sdk-${key}`, type: "paragraph", content: text });
  }
  document.metadata.reportNo = `${ref} · ${runId}`;
  document.metadata.tags = [...(document.metadata.tags ?? []), "deep-analysis-sdk", `run:${runId}`];
  if (caseName) document.metadata.subtitle = `${caseName}｜${document.metadata.subtitle ?? "deep-analysis"}`;
  return document;
}
