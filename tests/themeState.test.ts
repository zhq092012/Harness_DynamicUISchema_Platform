import assert from "node:assert/strict";
import test from "node:test";
import { applyThemeToDocument } from "../src/theme/applyThemeToDocument.ts";
import {
  parseStoredThemePreference,
  readStoredThemePreference,
  resolveTheme,
  writeStoredThemePreference,
} from "../src/theme/themeState.ts";

test("parseStoredThemePreference：无效值回退默认主题 dark-navy", () => {
  assert.equal(parseStoredThemePreference(null), "dark-navy");
  assert.equal(parseStoredThemePreference("invalid"), "dark-navy");
  assert.equal(parseStoredThemePreference("light"), "light");
  assert.equal(parseStoredThemePreference("system"), "system");
  assert.equal(parseStoredThemePreference("dark-navy"), "dark-navy");
});

test("resolveTheme：手动设置不受系统影响", () => {
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
  assert.equal(resolveTheme("dark-navy", false), "dark-navy");
  assert.equal(resolveTheme("dark-navy", true), "dark-navy");
});

test("resolveTheme：system 跟随系统深浅", () => {
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");
});

test("localStorage 读写与异常降级", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
  assert.equal(readStoredThemePreference(storage), "dark-navy");
  writeStoredThemePreference(storage, "dark");
  assert.equal(readStoredThemePreference(storage), "dark");
  writeStoredThemePreference(storage, "dark-navy");
  assert.equal(readStoredThemePreference(storage), "dark-navy");

  const throwing = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
  };
  assert.equal(readStoredThemePreference(throwing), "dark-navy");
  assert.doesNotThrow(() => writeStoredThemePreference(throwing, "light"));
});

test("深蓝态势主题使用独立的主题属性和浏览器深色外观", () => {
  const attributes = new Map<string, string>();
  const style = { colorScheme: "" };
  const root = {
    setAttribute: (key: string, value: string) => attributes.set(key, value),
    style,
  } as unknown as HTMLElement;

  applyThemeToDocument("dark-navy", root);
  assert.equal(attributes.get("data-theme"), "dark-navy");
  assert.equal(style.colorScheme, "dark");
  applyThemeToDocument("light", root);
  assert.equal(attributes.get("data-theme"), "light");
  assert.equal(style.colorScheme, "light");
});
