/**
 * 把云图 Agent 的原文拆成可展示的块。
 * 不补写截断内容，不把空字段当成截断。
 */

/** 编号事件里实际写出的字段。 */
export interface CloudMapEventRecord {
  /** 仅用于界面选择的局部 id。 */
  localId: string;
  /** 事件标题。 */
  title: string;
  /** 原文中出现的键值。 */
  fields: Record<string, string>;
  /** 这一条的原文。 */
  raw: string;
}

/** 一个完整的 item 候选。 */
export interface CloudMapCandidateItem {
  /** 仅用于界面选择的局部 id，不是 sourceNodeId。 */
  localId: string;
  /** 原文里的 sourceNodeId。可重复。 */
  sourceNodeId: string | null;
  /** 摘要。 */
  summary: string;
  /** 置信度。不是数字时为 null。 */
  confidence: number | null;
  /** 详情全文。 */
  details: string;
  /** 是否剪枝。 */
  pruned: boolean;
  /** 这个 item 的原文。 */
  raw: string;
}

/** 展示块。 */
export type CloudMapDisplayBlock =
  /** 普通 Markdown。 */
  | { type: "markdown"; id: string; content: string }
  /** 编号事件。 */
  | { type: "event-list"; id: string; events: CloudMapEventRecord[] }
  /** 回答里写出的阶段标题。 */
  | { type: "stage"; id: string; title: string }
  /** 完整 item。 */
  | { type: "candidate-list"; id: string; items: CloudMapCandidateItem[] }
  /** 因不完整而舍弃的片段说明。 */
  | { type: "discarded"; id: string; reason: string };

/** 适配结果。 */
export interface CloudMapAdaptedAnswer {
  /** 按原文顺序排列的块。 */
  blocks: CloudMapDisplayBlock[];
  /** 被舍弃的不完整 item 数量。 */
  discardedCount: number;
}

/**
 * @param text - Agent 正文
 */
export function adaptCloudMapAnswer(text: string): CloudMapAdaptedAnswer {
  const source = text.replace(/\r\n/g, "\n");
  if (!source.trim()) {
    return { blocks: [], discardedCount: 0 };
  }
  if (source.includes("--- item ")) {
    return adaptItemAnswer(source);
  }
  if (/\d+\.\s+\*\*事件标题\*\*/.test(source)) {
    return { blocks: [{ type: "event-list", id: "events", events: parseEvents(source) }], discardedCount: 0 };
  }
  return { blocks: [{ type: "markdown", id: "markdown", content: source.trim() }], discardedCount: 0 };
}

/**
 * @param text - 含 item 的回答
 */
function adaptItemAnswer(text: string): CloudMapAdaptedAnswer {
  const blocks: CloudMapDisplayBlock[] = [];
  let discardedCount = 0;
  const parts = text.split(/(?=【第\s*\d+\/\d+\s*步 · )/);
  parts.forEach((part, partIndex) => {
    const title = part.match(/^【第\s*\d+\/\d+\s*步 · [^】]+】/)?.[0];
    const body = title ? part.slice(title.length) : part;
    if (title) {
      blocks.push({ type: "stage", id: `stage_${partIndex + 1}`, title });
    }
    const items: CloudMapCandidateItem[] = [];
    const pattern = /--- item \d+ ---[\s\S]*?(?=--- item \d+ ---|$)/g;
    const matches = body.match(pattern) ?? [];
    matches.forEach((rawItem, itemIndex) => {
      if (!isCompleteItem(rawItem)) {
        discardedCount += 1;
        return;
      }
      items.push(parseItem(rawItem.trim(), `${partIndex + 1}_${itemIndex + 1}`));
    });
    if (items.length > 0) {
      blocks.push({ type: "candidate-list", id: `candidates_${partIndex + 1}`, items });
    }
  });
  if (discardedCount > 0) {
    blocks.push({ type: "discarded", id: "discarded", reason: `有 ${discardedCount} 个未完成片段已舍弃` });
  }
  if (blocks.length === 0) {
    blocks.push({ type: "markdown", id: "markdown", content: text.trim() });
  }
  return { blocks, discardedCount };
}

/**
 * 完整 item 必须写到 pruned 行。半句截断没有这一行。
 *
 * @param rawItem - 一个 item 片段
 */
function isCompleteItem(rawItem: string): boolean {
  return /^pruned:\s*/m.test(rawItem);
}

/**
 * @param rawItem - 完整 item 原文
 * @param localId - 界面局部 id
 */
function parseItem(rawItem: string, localId: string): CloudMapCandidateItem {
  const summary = field(rawItem, "summary") ?? "";
  const confidenceText = field(rawItem, "confidence");
  const confidence = confidenceText !== null && Number.isFinite(Number(confidenceText)) ? Number(confidenceText) : null;
  const details = field(rawItem, "details") ?? "";
  const pruned = field(rawItem, "pruned") === "true";
  return {
    localId,
    sourceNodeId: field(rawItem, "sourceNodeId"),
    summary,
    confidence,
    details,
    pruned,
    raw: rawItem.trim(),
  };
}

/**
 * @param rawItem - item 原文
 * @param name - 字段名
 */
function field(rawItem: string, name: string): string | null {
  const match = rawItem.match(new RegExp(`^${name}:\\s*([\\s\\S]*?)(?=\\n[A-Za-z][A-Za-z]*:|\\n---|$)`, "m"));
  if (!match) {
    return null;
  }
  return match[1].trim();
}

/**
 * @param text - 事件列表原文
 */
function parseEvents(text: string): CloudMapEventRecord[] {
  const chunks = text.split(/(?=^\d+\.\s+\*\*事件标题\*\*)/m).filter((chunk) => /\*\*事件标题\*\*/.test(chunk));
  return chunks.map((chunk, index) => {
    const title = chunk.match(/\*\*事件标题\*\*：\s*(.+)/)?.[1]?.trim() ?? `事件 ${index + 1}`;
    const fields: Record<string, string> = {};
    for (const match of chunk.matchAll(/\*\*([^*]+)\*\*：\s*([^\n]+)/g)) {
      fields[match[1].trim()] = match[2].trim();
    }
    return { localId: `event_${index + 1}`, title, fields, raw: chunk.trim() };
  });
}

/**
 * 从原文提取已经写出的经纬度。没有成对数字时返回空数组。
 *
 * @param text - 回答或单条记录
 */
export function readCoordinatePairs(text: string): Array<{ latitude: number; longitude: number }> {
  const pairs: Array<{ latitude: number; longitude: number }> = [];
  const pattern = /(?:lat(?:itude)?|纬度)\s*[:："]*\s*(-?\d+(?:\.\d+)?)[\s\S]{0,80}?(?:lon(?:gitude)?|经度)\s*[:："]*\s*(-?\d+(?:\.\d+)?)/gi;
  for (const match of text.matchAll(pattern)) {
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    if (latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
      pairs.push({ latitude, longitude });
    }
  }
  return pairs;
}
