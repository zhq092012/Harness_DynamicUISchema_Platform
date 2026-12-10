/** 从文本中切出的一个 Markdown 围栏。 */
interface MarkdownFence {
  /** 围栏语言，空字符串表示未标注 */
  lang: string;
  /** 围栏内部文本 */
  body: string;
}

/**
 * 找出成对的 Markdown 围栏。奇数个反引号视为不完整。
 *
 * @param text - 原始文本
 * @returns 围栏列表，或不完整标记
 */
function readFences(text: string): MarkdownFence[] | "incomplete" {
  const token = /```/g;
  const marks = [...text.matchAll(token)];
  if (marks.length === 0) return [];
  if (marks.length % 2 !== 0) return "incomplete";

  const fences: MarkdownFence[] = [];
  for (let index = 0; index < marks.length; index += 2) {
    const open = marks[index].index ?? 0;
    const close = marks[index + 1].index ?? 0;
    const inner = text.slice(open + 3, close);
    const lineBreak = inner.indexOf("\n");
    const lang = (lineBreak === -1 ? inner : inner.slice(0, lineBreak)).trim();
    const body = lineBreak === -1 ? "" : inner.slice(lineBreak + 1);
    fences.push({ lang, body: body.trim() });
  }
  return fences;
}

/**
 * 未标注语言或 json 语言的围栏视为 Schema 候选。
 *
 * @param lang - 围栏语言
 */
function isJsonFence(lang: string): boolean {
  return lang === "" || lang.toLowerCase() === "json";
}

/**
 * 从指定下标起提取平衡 JSON 对象。
 *
 * @param text - 原始文本
 * @param start - `{` 位置
 */
function extractBalancedJsonObjectFrom(text: string, start: number): string | null {
  if (start < 0 || text[start] !== "{") {
    return null;
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]!;
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, index + 1);
      }
    }
  }
  return null;
}

/**
 * 在无围栏或混杂说明文字时，提取第一个平衡的 JSON 对象子串。
 *
 * @param text - 原始文本
 */
function extractBalancedJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  return extractBalancedJsonObjectFrom(text, start);
}

/**
 * 扫描正文中的候选 JSON，优先返回合法 UI Schema（version=1.0 + components）。
 *
 * @param text - final_answer 或 assistant 消息
 */
function findUiSchemaJsonText(text: string): string | null {
  const candidates: string[] = [];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] !== "{") continue;
    const balanced = extractBalancedJsonObjectFrom(text, index);
    if (balanced) candidates.push(balanced);
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      if (
        parsed.version === "1.0" &&
        Array.isArray(parsed.components) &&
        parsed.components.length > 0
      ) {
        return candidate;
      }
    } catch {
      /* 尝试下一个 */
    }
  }

  let best: string | null = null;
  for (const candidate of candidates) {
    try {
      JSON.parse(candidate);
      if (!best || candidate.length > best.length) {
        best = candidate;
      }
    } catch {
      /* skip */
    }
  }
  return best;
}

/**
 * 围栏未闭合时，尝试从 ```json 正文中提取完整 JSON 对象（Harness 截断常见问题）。
 *
 * @param text - 原始 final_answer
 * @returns 平衡的 JSON 子串，或 null
 */
function tryParseBalancedJson(candidate: string | null): string | null {
  if (!candidate) return null;
  try {
    JSON.parse(candidate);
    return candidate;
  } catch {
    return null;
  }
}

/**
 * 围栏未闭合或正文中夹杂额外反引号时，从最后一个 json 围栏或裸对象恢复。
 *
 * @param text - final_answer
 */
function recoverJsonFromIncompleteFence(text: string): string | null {
  const markers = [...text.matchAll(/```(?:json)?\s*\r?\n?/gi)];
  if (markers.length > 0) {
    const last = markers[markers.length - 1];
    const bodyStart = (last.index ?? 0) + last[0].length;
    let body = text.slice(bodyStart).replace(/```[\s\S]*$/, "").trim();
    const balanced = tryParseBalancedJson(findUiSchemaJsonText(body) ?? extractBalancedJsonObject(body));
    if (balanced) return balanced;
  }

  const stripped = text.replace(/```[a-zA-Z]*\s*\r?\n?/g, "").trim();
  const fromStripped = tryParseBalancedJson(
    findUiSchemaJsonText(stripped) ?? extractBalancedJsonObject(stripped),
  );
  if (fromStripped) return fromStripped;

  return tryParseBalancedJson(findUiSchemaJsonText(text) ?? extractBalancedJsonObject(text));
}

/**
 * 围栏解析失败时的最后兜底。
 *
 * @param trimmed - 正文
 * @param emptyLabel - 字段名
 * @param error - 原失败原因
 */
function failOrRecover(
  trimmed: string,
  emptyLabel: string,
  error: string,
): { ok: true; jsonText: string } | { ok: false; error: string } {
  const recovered = recoverJsonFromIncompleteFence(trimmed);
  if (recovered) {
    return { ok: true, jsonText: recovered };
  }
  void emptyLabel;
  return { ok: false, error };
}

/** isolateSchemaJson 期望解析的产物类型（仅影响失败文案）。 */
export type IsolateSchemaJsonExpectedArtifact = "UI Schema" | "ReportDocument";

export function isolateSchemaJson(
  raw: string,
  emptyLabel = "内容",
  expectedArtifact: IsolateSchemaJsonExpectedArtifact = "UI Schema",
): { ok: true; jsonText: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: `${emptyLabel}为空，无法解析 ${expectedArtifact}` };
  }

  const fences = readFences(trimmed);
  if (fences === "incomplete") {
    const recovered = recoverJsonFromIncompleteFence(trimmed);
    if (recovered) {
      return { ok: true, jsonText: recovered };
    }
    return {
      ok: false,
      error: `${emptyLabel}的 Markdown 代码块不完整（JSON 可能被截断，请缩短 Schema 或提高 Agent 输出上限）`,
    };
  }

  const jsonFences = fences.filter((fence) => isJsonFence(fence.lang));
  const otherFences = fences.filter((fence) => !isJsonFence(fence.lang));

  if (jsonFences.length > 1) {
    return { ok: false, error: `${emptyLabel}包含多个 JSON，不能确定唯一 ${expectedArtifact}` };
  }
  if (jsonFences.length === 1 && otherFences.length > 0) {
    return {
      ok: false,
      error: `${emptyLabel}包含多个不同类型的代码块，不能确定唯一 ${expectedArtifact}`,
    };
  }
  if (jsonFences.length === 0 && otherFences.length > 0) {
    return failOrRecover(trimmed, emptyLabel, `${emptyLabel}没有找到 JSON`);
  }

  if (jsonFences.length === 1) {
    const fenced = jsonFences[0]!.body.trim();
    if (fenced.startsWith("{") && fenced.endsWith("}")) {
      return { ok: true, jsonText: fenced };
    }
  }

  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return { ok: true, jsonText: trimmed };
  }

  const embedded = findUiSchemaJsonText(trimmed) ?? extractBalancedJsonObject(trimmed);
  if (embedded) {
    try {
      JSON.parse(embedded);
      return { ok: true, jsonText: embedded };
    } catch {
      /* 继续走失败分支 */
    }
  }

  if (jsonFences.length === 0) {
    return failOrRecover(
      trimmed,
      emptyLabel,
      `${emptyLabel}含有 Markdown 围栏以外的内容或无法定位唯一 JSON 对象，不能当作 ${expectedArtifact}`,
    );
  }

  return failOrRecover(trimmed, emptyLabel, `${emptyLabel}没有找到完整的 JSON 对象`);
}
