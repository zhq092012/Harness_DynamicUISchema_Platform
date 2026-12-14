/**
 * 把节点引用原文（事件列表、item 块、Markdown）解析为侧栏可读的键值对与章节。
 */

/** 侧栏一条键值行。 */
export interface CloudMapInspectorFieldRow {
  /** 展示用字段名。 */
  key: string;
  /** 字段值（已 trim）。 */
  value: string;
}

/** 侧栏一个正文章节。 */
export interface CloudMapInspectorSection {
  /** 章节标题；空字符串表示「正文」。 */
  title: string;
  /** 章节正文（pre 展示）。 */
  content: string;
}

/** 解析结果。 */
export interface CloudMapInspectorParsed {
  /** 条目级键值（元数据）。 */
  fields: CloudMapInspectorFieldRow[];
  /** 分段正文。 */
  sections: CloudMapInspectorSection[];
}

const BOLD_KV =
  /(?:^|\n)\s*(?:[-*]\s+)?\*\*([^*]+)\*\*\s*[：:]\s*([^\n]+)/g;

const PLAIN_KV_LINE =
  /^(?!#)(?!---)(?!pruned:)(?!--- item)([A-Za-z\u4e00-\u9fff][^：:\n]{0,48})[：:]\s*(.+)$/;

const ITEM_FIELD_LINE =
  /^(sourceNodeId|summary|confidence|details|riskLevel|isRecommended|weaponMismatch|pruned)\s*:\s*(.*)$/i;

/**
 * 规范化时间等尾部多余的 `.0`。
 *
 * @param value - 原始值
 */
function normalizeInspectorFieldValue(value: string): string {
  return value.trim().replace(/(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\.0\b/, "$1");
}

/**
 * 向 fields 追加一条（同 key 不重复）。
 *
 * @param fields - 已收集键值
 * @param key - 键
 * @param value - 值
 */
function pushField(fields: CloudMapInspectorFieldRow[], key: string, value: string): void {
  const trimmedKey = key.trim();
  const trimmedValue = normalizeInspectorFieldValue(value);
  if (!trimmedKey || !trimmedValue) {
    return;
  }
  if (fields.some((row) => row.key === trimmedKey)) {
    return;
  }
  fields.push({ key: trimmedKey, value: trimmedValue });
}

/**
 * 收集 Markdown 中加粗键值行。
 *
 * @param text - 片段
 * @param fields - 输出
 */
function collectBoldKeyValues(text: string, fields: CloudMapInspectorFieldRow[]): void {
  for (const match of text.matchAll(BOLD_KV)) {
    const key = match[1];
    const value = match[2];
    if (!key || value === undefined) {
      continue;
    }
    pushField(fields, key, value);
  }
}

/**
 * 收集 item 块顶部的 `name: value` 行（不含 details 多行体）。
 *
 * @param rawItem - 含 `--- item` 的原文
 * @param fields - 输出
 */
function collectItemHeaderFields(rawItem: string, fields: CloudMapInspectorFieldRow[]): void {
  const detailsIndex = rawItem.search(/\ndetails:\s*\n/);
  const header = detailsIndex >= 0 ? rawItem.slice(0, detailsIndex) : rawItem;
  for (const line of header.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("---")) {
      continue;
    }
    const match = trimmed.match(ITEM_FIELD_LINE);
    if (!match?.[1] || match[2] === undefined) {
      continue;
    }
    const name = match[1];
    if (name.toLowerCase() === "details") {
      continue;
    }
    pushField(fields, name, match[2]);
  }
  const tailFields = rawItem.matchAll(
    /^(riskLevel|isRecommended|weaponMismatch|pruned)\s*:\s*(.+)$/gim,
  );
  for (const match of tailFields) {
    if (match[1] && match[2] !== undefined) {
      pushField(fields, match[1], match[2]);
    }
  }
}

/**
 * 解析 details 内「1. **章节名**」编号小节（红方研判等长文）。
 *
 * @param details - item details 正文
 */
export function parseItemDetailsNumberedSections(details: string): CloudMapInspectorSection[] {
  const text = details.replace(/\r\n/g, "\n").trim();
  if (!text) {
    return [];
  }
  const parts = text.split(/(?=^\d+\.\s+\*\*)/m).map((part) => part.trim()).filter((part) => /^\d+\.\s+\*\*/.test(part));
  if (parts.length === 0) {
    return [];
  }
  return parts.map((part) => {
    const title = part.match(/^\d+\.\s+\*\*([^*]+)\*\*/)?.[1]?.trim() ?? "章节";
    const content = part.replace(/^\d+\.\s+\*\*[^*]+\*\*\s*:?\s*/m, "").trim();
    return { title, content };
  }).filter((section) => section.title || section.content.trim());
}

/**
 * 从 details 正文拆章节：`标题：` 或 assessment 固定标题。
 *
 * @param details - details 字段正文
 */
function splitDetailsIntoSections(details: string): CloudMapInspectorSection[] {
  const sections: CloudMapInspectorSection[] = [];
  if (!details.trim()) {
    return sections;
  }
  const headerPattern = /(?:^|\n)([^#\n][^：:\n]{1,40})[：:]\s*(?=\n)/g;
  const hits: Array<{ title: string; start: number; headerEnd: number }> = [];
  let match = headerPattern.exec(details);
  while (match) {
    const title = match[1]?.trim() ?? "";
    if (title && !/^[-*]\s/.test(title)) {
      hits.push({ title, start: match.index, headerEnd: headerPattern.lastIndex });
    }
    match = headerPattern.exec(details);
  }
  if (hits.length === 0) {
    sections.push({ title: "正文", content: details.trim() });
    return sections;
  }
  const preamble = details.slice(0, hits[0]?.start ?? 0).trim();
  if (preamble) {
    sections.push({ title: "正文", content: preamble });
  }
  for (let index = 0; index < hits.length; index += 1) {
    const current = hits[index];
    const next = hits[index + 1];
    if (!current) {
      continue;
    }
    const body = details.slice(current.headerEnd, next?.start ?? details.length).trim();
    if (body) {
      sections.push({ title: current.title, content: body });
    }
  }
  return sections;
}

/**
 * 按 `## ` 标题拆分 Markdown 章节。
 *
 * @param text - Markdown
 */
function splitMarkdownHeadings(text: string): CloudMapInspectorSection[] {
  const parts = text.split(/(?=^##\s+)/m).map((part) => part.trim()).filter(Boolean);
  if (parts.length <= 1 && !/^##\s+/m.test(text)) {
    return [];
  }
  return parts.map((part) => {
    const lines = part.split("\n");
    const heading = lines[0]?.replace(/^##\s*/, "").trim() ?? "章节";
    const content = lines.slice(1).join("\n").trim();
    return { title: heading, content };
  }).filter((section) => section.content || section.title);
}

/**
 * 去掉已收录为键值的行，剩余合并为一段正文。
 *
 * @param text - 原文
 * @param fields - 已解析键值
 */
function residueBody(text: string, fields: CloudMapInspectorFieldRow[]): string {
  const lines = text.split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    if (/^\d+\.\s+\*\*/.test(trimmed)) {
      continue;
    }
    let consumed = false;
    for (const match of trimmed.matchAll(/\*\*([^*]+)\*\*\s*[：:]\s*([^\n]+)/g)) {
      const key = match[1]?.trim();
      const value = match[2]?.trim();
      if (key && value && fields.some((row) => row.key === key && row.value === normalizeInspectorFieldValue(value))) {
        consumed = true;
      }
    }
    const plain = trimmed.match(PLAIN_KV_LINE);
    if (plain?.[1] && plain[2] && fields.some((row) => row.key === plain[1].trim())) {
      consumed = true;
    }
    if (ITEM_FIELD_LINE.test(trimmed)) {
      consumed = true;
    }
    if (!consumed) {
      kept.push(line);
    }
  }
  return kept.join("\n").trim();
}

/**
 * 解析节点 cite 原文，供 Graph 右侧说明区展示。
 *
 * @param source - 节点 `citeContent` 或等价 Markdown
 */
export function parseCloudMapNodeInspectorContent(source: string): CloudMapInspectorParsed {
  const text = source.replace(/\r\n/g, "\n").trim();
  const fields: CloudMapInspectorFieldRow[] = [];
  const sections: CloudMapInspectorSection[] = [];

  if (!text) {
    return { fields, sections };
  }

  if (text.includes("--- item ")) {
    collectItemHeaderFields(text, fields);
    const detailsMatch = text.match(/\ndetails:\s*\n([\s\S]*?)(?=\n(?:riskLevel|isRecommended|weaponMismatch|pruned)\s*:|$)/i);
    const detailsBody = detailsMatch?.[1]?.trim() ?? "";
    collectBoldKeyValues(detailsBody, fields);
    for (const line of detailsBody.split("\n")) {
      const plain = line.trim().match(PLAIN_KV_LINE);
      if (plain?.[1] && plain[2]) {
        pushField(fields, plain[1], plain[2]);
      }
    }
    const numberedSections = parseItemDetailsNumberedSections(detailsBody);
    if (numberedSections.length > 0) {
      sections.push(...numberedSections);
    } else {
      sections.push(...splitDetailsIntoSections(detailsBody));
    }
    return { fields, sections: sections.filter((s) => s.content.trim()) };
  }

  collectBoldKeyValues(text, fields);

  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const plain = trimmed.match(PLAIN_KV_LINE);
    if (plain?.[1] && plain[2]) {
      pushField(fields, plain[1], plain[2]);
    }
  }

  const headingSections = splitMarkdownHeadings(text);
  if (headingSections.length > 0) {
    for (const section of headingSections) {
      const sectionFields: CloudMapInspectorFieldRow[] = [];
      collectBoldKeyValues(section.content, sectionFields);
      let body = section.content;
      for (const row of sectionFields) {
        pushField(fields, row.key, row.value);
        body = body.replace(
          new RegExp(`(?:^|\\n)\\s*(?:[-*]\\s+)?\\*\\*${row.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\*\\*\\s*[：:]\\s*[^\\n]+`, "g"),
          "",
        );
      }
      const cleaned = body.trim();
      if (cleaned) {
        sections.push({ title: section.title, content: cleaned });
      } else if (section.title) {
        sections.push({ title: section.title, content: sectionFields.map((r) => `${r.key}：${r.value}`).join("\n") });
      }
    }
    return { fields, sections: sections.filter((s) => s.content.trim() || s.title) };
  }

  const body = residueBody(text, fields);
  if (body) {
    sections.push({ title: "正文", content: body });
  }

  return {
    fields,
    sections: sections.filter((section) => section.content.trim()),
  };
}