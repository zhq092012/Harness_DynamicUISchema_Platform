import assert from "node:assert/strict";
import test from "node:test";
import {
  parseStoredThemePreference,
  readStoredThemePreference,
  resolveTheme,
  writeStoredThemePreference,
} from "../src/theme/themeState.ts";

test("parseStoredThemePreference：无效值回退 system", () => {
  assert.equal(parseStoredThemePreference(null), "system");
  assert.equal(parseStoredThemePreference("invalid"), "system");
  assert.equal(parseStoredThemePreference("light"), "light");
});

test("resolveTheme：手动 light/dark 不受系统影响", () => {
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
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
  assert.equal(readStoredThemePreference(storage), "system");
  writeStoredThemePreference(storage, "dark");
  assert.equal(readStoredThemePreference(storage), "dark");

  const throwing = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
  };
  assert.equal(readStoredThemePreference(throwing), "system");
  assert.doesNotThrow(() => writeStoredThemePreference(throwing, "light"));
});