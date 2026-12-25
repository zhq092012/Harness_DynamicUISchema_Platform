import { test } from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown } from "../src/services/markdown";

test("renders escaped table delimiters, blank lines, and row break markers", () => {
  const source = String.raw`前文

\| 编号 | 类型 | 级别 |

\| --- | --- | --- |

\| AN-001 | 轨迹断点 | 高 |\
\| AN-002 | 速度突变 | 中 |

后文`;
  // The supplied format may escape every delimiter.
  const escaped = source.split("\n").map(line => line.startsWith("\\|") ? line.replace(/(?<!\\)\|/g, "\\|") : line).join("\n");
  const { html, error } = renderMarkdown(escaped);
  assert.equal(error, "");
  assert.match(html, /<table>/);
  assert.equal((html.match(/<tr>/g) || []).length, 3);
  assert.match(html, /<td>AN-002<\/td>/);
  assert.match(html, /<p>后文<\/p>/);
});

test("preserves fenced code and normal Markdown", () => {
  const source = '```md\n\\| A \\| B \\|\n\\| --- \\| --- \\|\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |';
  const { html } = renderMarkdown(source);
  assert.match(html, /\\\| A \\\| B \\\|/);
  assert.equal((html.match(/<table>/g) || []).length, 1);
});
