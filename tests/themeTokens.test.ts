import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  chartTokensForResolvedTheme,
  DARK_CHART_TOKENS,
  LIGHT_CHART_TOKENS,
  readChartTokensFromDocument,
} from "../src/theme/chartTokens.ts";

const themeCssPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src/styles/theme.css",
);

const REQUIRED_TOKEN_NAMES = [
  "--color-page",
  "--color-surface",
  "--color-text-primary",
  "--color-border",
  "--color-primary",
  "--chart-grid",
  "--chart-tooltip-bg",
  "--chart-tooltip-text",
];

test("theme.css 包含每个主题的核心语义 Token", () => {
  const css = readFileSync(themeCssPath, "utf8");
  for (const theme of ["light", "dark", "dark-navy"]) {
    const block = css.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]+)\\}`))?.[1];
    assert.ok(block, `缺少主题 ${theme}`);
    for (const name of REQUIRED_TOKEN_NAMES) {
      assert.ok(block.includes(`${name}:`), `${theme} 缺少 ${name}`);
    }
  }
});

test("chartTokensForResolvedTheme 返回完整调色板", () => {
  const light = chartTokensForResolvedTheme("light");
  const dark = chartTokensForResolvedTheme("dark");
  assert.equal(light.seriesPalette.length, 5);
  assert.notEqual(light.tooltipBg, dark.tooltipBg);
  assert.equal(light.seriesPrimary, LIGHT_CHART_TOKENS.seriesPrimary);
  assert.equal(dark.seriesPrimary, DARK_CHART_TOKENS.seriesPrimary);
});

test("图表从深蓝态势主题读取八色调色板并使用同主题回退", () => {
  const doc = {
    documentElement: { getAttribute: () => "dark-navy" },
    defaultView: {
      getComputedStyle: () => ({
        getPropertyValue: (name: string) => name === "--chart-color-8" ? "#778899" : "",
      }),
    },
  } as unknown as Document;
  const tokens = readChartTokensFromDocument(doc);
  assert.equal(tokens.tooltipBg, "#1a2332");
  assert.deepEqual(tokens.seriesPalette, [
    "#3b82f6", "#22b8cf", "#10b981", "#8b5cf6", "#f59e0b", "#ef4444", "#f97316", "#778899",
  ]);
});
