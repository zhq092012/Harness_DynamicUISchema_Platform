import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  chartTokensForResolvedTheme,
  DARK_CHART_TOKENS,
  LIGHT_CHART_TOKENS,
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

test("theme.css 包含核心语义 Token（Light 与 Dark）", () => {
  const css = readFileSync(themeCssPath, "utf8");
  for (const name of REQUIRED_TOKEN_NAMES) {
    assert.match(css, new RegExp(`${name.replace(/-/g, "\\-")}:`), `${name} missing`);
  }
  assert.match(css, /\[data-theme="dark"\]/);
});

test("chartTokensForResolvedTheme 返回完整调色板", () => {
  const light = chartTokensForResolvedTheme("light");
  const dark = chartTokensForResolvedTheme("dark");
  assert.equal(light.seriesPalette.length, 5);
  assert.notEqual(light.tooltipBg, dark.tooltipBg);
  assert.equal(light.seriesPrimary, LIGHT_CHART_TOKENS.seriesPrimary);
  assert.equal(dark.seriesPrimary, DARK_CHART_TOKENS.seriesPrimary);
});