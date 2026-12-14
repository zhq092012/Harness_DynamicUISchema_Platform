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

/** 编号异常列表中的单条（Harness 常见「1. **标题**」形态）。 */
export interface CloudMapNumberedAnomalyItem {
  /** 界面局部 id。 */
  localId: string;
  /** 加粗标题（不含星号）。 */
  title: string;
  /** 条目内「异常点」一行摘要；无则为 null。 */
  anomalyPoint: string | null;
  /** 该条全文。 */
  raw: string;
}

/** 异常分析中的一个 Markdown 章节。 */
export interface CloudMapAnomalySection {
  /** 界面局部 id。 */
  localId: string;
  /** 章节标题（含 emoji）。 */
  heading: string;
  /** 章节正文。 */
  content: string;
}

/** 展示块。 */
export type CloudMapDisplayBlock =
  /** 普通 Markdown。 */
  | { type: "markdown"; id: string; content: string }
  /**
   * 异常分析：图上只挂「威胁判断」节点；其它章节在 Graph 右侧面板。
   */
  | {
    type: "anomaly-analysis";
    id: string;
    /** 下一轮意图分析应引用的威胁判断全文。 */
    threat: CloudMapAnomalySection & { raw: string };
    /** 侧栏展示的其余章节。 */
    sections: CloudMapAnomalySection[];
  }
  /** 编号事件。 */
  | { type: "event-list"; id: string; events: CloudMapEventRecord[] }
  /** 编号异常（每条上图一个节点，可单独引用进意图分析）。 */
  | { type: "anomaly-item-list"; id: string; items: CloudMapNumberedAnomalyItem[] }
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
  const numberedAnomalies = parseNumberedAnomalyItems(source);
  if (numberedAnomalies.length > 0) {
    return { blocks: [{ type: "anomaly-item-list", id: "anomalies", items: numberedAnomalies }], discardedCount: 0 };
  }
  const anomaly = parseAnomalyAnalysisMarkdown(source);
  if (anomaly) {
    return { blocks: [anomaly], discardedCount: 0 };
  }
  return { blocks: [{ type: "markdown", id: "markdown", content: source.trim() }], discardedCount: 0 };
}

/**
 * 解析「1. **某某异常**：」形态的编号异常列表；与事件列表（事件标题）区分。
 *
 * @param text - Agent 正文
 */
function parseNumberedAnomalyItems(text: string): CloudMapNumberedAnomalyItem[] {
  const chunks = text.split(/(?=^\d+\.\s+\*\*)/m).filter((chunk) => /^\d+\.\s+\*\*/.test(chunk.trim()));
  if (chunks.length === 0) {
    return [];
  }
  if (chunks.some((chunk) => /\*\*事件标题\*\*/.test(chunk))) {
    return [];
  }
  return chunks.map((chunk, index) => {
    const trimmed = chunk.trim();
    const nameField = trimmed.match(/\*\*名称\*\*\s*[：:]\s*([^\n]+)/)?.[1]?.trim();
    const callsignField = trimmed.match(/\*\*呼号(?:\(callsign\))?\*\*\s*[：:]\s*([^\n]+)/i)?.[1]?.trim();
    const icaoField = trimmed.match(/\*\*识别码(?:\(icao24\))?\*\*\s*[：:]\s*([^\n]+)/i)?.[1]?.trim();
    const title =
      callsignField
      ?? nameField
      ?? icaoField
      ?? trimmed.match(/^\d+\.\s+\*\*([^*]+)\*\*/)?.[1]?.trim()
      ?? `异常 ${index + 1}`;
    const anomalyPoint = trimmed.match(/\*\*异常点\*\*[：:]\s*([^\n]+)/)?.[1]?.trim() ?? null;
    return {
      localId: `anomaly_${index + 1}`,
      title,
      anomalyPoint,
      raw: trimmed,
    };
  });
}

/**
 * 识别多章节异常分析；必须包含「威胁判断」才拆分为 anomaly-analysis。
 *
 * @param text - Agent 正文
 */
function parseAnomalyAnalysisMarkdown(text: string): Extract<CloudMapDisplayBlock, { type: "anomaly-analysis" }> | null {
  const parts = text.split(/(?=^##\s+)/m).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) {
    return null;
  }
  const parsed = parts.map((part, index) => {
    const lines = part.split("\n");
    const headingLine = lines[0]?.replace(/^##\s*/, "").trim() ?? `章节 ${index + 1}`;
    const content = lines.slice(1).join("\n").trim();
    return {
      localId: `section_${index + 1}`,
      heading: headingLine,
      content,
    };
  });
  const threatIndex = parsed.findIndex((section) => section.heading.includes("威胁判断"));
  if (threatIndex < 0) {
    return null;
  }
  const threat = parsed[threatIndex];
  if (!threat) {
    return null;
  }
  const threatRaw = `## ${threat.heading}\n${threat.content}`.trim();
  const sections = parsed.filter((_, index) => index !== threatIndex);
  return {
    type: "anomaly-analysis",
    id: "anomaly",
    threat: { ...threat, localId: "threat", raw: threatRaw },
    sections,
  };
}

/**
 * 完整 item 必须写到 pruned 行。流式截断或半截 item 没有这一行。
 *
 * @param rawItem - 一个 item 片段（含 --- item N --- 头）
 */
export function isCompleteCloudMapItem(rawItem: string): boolean {
  return /^pruned:\s*/m.test(rawItem);
}

/**
 * 从第一个未写完的 item 起裁掉尾部（含该 item 标题行），避免半截污染结果图与引用。
 *
 * @param text - 含 item 块的助手正文
 */
export function sanitizeTruncatedCloudMapItemAnswer(text: string): { text: string; discardedTailItems: number } {
  if (!text.includes("--- item ")) {
    return { text, discardedTailItems: 0 };
  }
  const marker = /--- item \d+ ---/g;
  const starts: number[] = [];
  let match = marker.exec(text);
  while (match) {
    starts.push(match.index);
    match = marker.exec(text);
  }
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index]!;
    const end = starts[index + 1] ?? text.length;
    const rawItem = text.slice(start, end);
    if (!isCompleteCloudMapItem(rawItem)) {
      const discardedTailItems = starts.length - index;
      const trimmed = text.slice(0, start).replace(/\n---\s*$/m, "").trimEnd();
      return { text: trimmed, discardedTailItems };
    }
  }
  return { text, discardedTailItems: 0 };
}

/**
 * @param text - 含 item 的回答
 */
function adaptItemAnswer(text: string): CloudMapAdaptedAnswer {
  const { text: sanitized, discardedTailItems } = sanitizeTruncatedCloudMapItemAnswer(text);
  const blocks: CloudMapDisplayBlock[] = [];
  let discardedCount = discardedTailItems;
  const parts = sanitized.split(/(?=【第\s*\d+\/\d+\s*步 · )/);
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
      if (!isCompleteCloudMapItem(rawItem)) {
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
    blocks.push({ type: "markdown", id: "markdown", content: sanitized.trim() });
  }
  return { blocks, discardedCount };
}

/**
 * 读取 item 的 details 正文直到 pruned 行；避免 field() 在多行模式下被 `$` 截成首行。
 *
 * @param rawItem - 含 --- item --- 的片段
 */
export function readCloudMapItemDetailsBody(rawItem: string): string {
  const marker = /\ndetails:\n/;
  const matched = marker.exec(rawItem);
  if (!matched) {
    return field(rawItem, "details") ?? "";
  }
  const start = matched.index + matched[0].length;
  const tail = rawItem.slice(start);
  const pruneIndex = tail.search(/\npruned:/);
  const body = pruneIndex < 0 ? tail : tail.slice(0, pruneIndex);
  return body.trim();
}

/**
 * @param rawItem - 完整 item 原文
 * @param localId - 界面局部 id
 */
function parseItem(rawItem: string, localId: string): CloudMapCandidateItem {
  const summary = field(rawItem, "summary") ?? "";
  const confidenceText = field(rawItem, "confidence");
  const confidence = confidenceText !== null && Number.isFinite(Number(confidenceText)) ? Number(confidenceText) : null;
  const details = readCloudMapItemDetailsBody(rawItem);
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
 * 支持 lat/lon 标签、**坐标**：纬度, 经度（基础设施列表常见形态）。
 *
 * @param text - 回答或单条记录
 */
export function readCoordinatePairs(text: string): Array<{ latitude: number; longitude: number }> {
  const pairs: Array<{ latitude: number; longitude: number }> = [];
  const seen = new Set<string>();

  /**
   * @param latitude - 纬度
   * @param longitude - 经度
   */
  const pushPair = (latitude: number, longitude: number): void => {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return;
    }
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      return;
    }
    const key = `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    pairs.push({ latitude, longitude });
  };

  const labeledLatLon =
    /(?:lat(?:itude)?|纬度)\s*[:："]*\s*(-?\d+(?:\.\d+)?)[\s\S]{0,80}?(?:lon(?:gitude)?|经度)\s*[:："]*\s*(-?\d+(?:\.\d+)?)/gi;
  for (const match of text.matchAll(labeledLatLon)) {
    pushPair(Number(match[1]), Number(match[2]));
  }

  const chineseCoord =
    /(?:\*\*)?坐标(?:\*\*)?\s*[：:]\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/gi;
  for (const match of text.matchAll(chineseCoord)) {
    pushPair(Number(match[1]), Number(match[2]));
  }

  const positionField =
    /(?:\*\*)?位置经纬度(?:\(position\))?(?:\*\*)?\s*[：:]\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/gi;
  for (const match of text.matchAll(positionField)) {
    pushPair(Number(match[1]), Number(match[2]));
  }

  return pairs;
}
