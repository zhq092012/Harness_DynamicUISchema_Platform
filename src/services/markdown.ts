import MarkdownIt from "markdown-it";

export const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true });

// Some producers escape every table delimiter and add a hard-break marker to rows.
// Only repair blocks with a recognizable escaped header and separator.
function normalizeEscapedTables(source: string): string {
  const lines = source.split(/\r?\n/);
  const output: string[] = [];
  let fence: { char: string; length: number } | null = null;
  const isRow = (line: string) => /^\s*\\\|.*\\\|\s*\\?\s*$/.test(line);
  const normalizeRow = (line: string) => line.replace(/\s*\\\s*$/, "").replace(/\\\|/g, "|");
  const isSeparator = (line: string) => /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/.test(normalizeRow(line));

  for (let i = 0; i < lines.length; i++) {
    const marker = lines[i].match(/^ {0,3}(`{3,}|~{3,})/);
    if (marker) {
      const chars = marker[1];
      if (!fence) fence = { char: chars[0], length: chars.length };
      else if (chars[0] === fence.char && chars.length >= fence.length && /^\s*$/.test(lines[i].slice(marker[0].length))) fence = null;
      output.push(lines[i]);
      continue;
    }
    if (!fence && isRow(lines[i])) {
      let separator = i + 1;
      while (separator < lines.length && !lines[separator].trim()) separator++;
      if (separator < lines.length && isSeparator(lines[separator])) {
        output.push(normalizeRow(lines[i]), normalizeRow(lines[separator]));
        i = separator;
        let next = i + 1;
        while (next < lines.length && !lines[next].trim()) next++;
        if (next < lines.length && isRow(lines[next])) i = next - 1;
        while (i + 1 < lines.length && isRow(lines[i + 1])) output.push(normalizeRow(lines[++i]));
        continue;
      }
    }
    output.push(lines[i]);
  }
  return output.join("\n");
}

export function renderMarkdown(source: string): { html: string; error: string } {
  try {
    return { html: markdown.render(normalizeEscapedTables(source)), error: "" };
  } catch (error) {
    return { html: "", error: error instanceof Error ? error.message : String(error) };
  }
}
