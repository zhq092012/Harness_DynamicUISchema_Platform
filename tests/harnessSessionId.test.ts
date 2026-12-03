import assert from "node:assert/strict";
import test from "node:test";
import { isHarnessSessionId } from "../src/agent/harnessSessionId.ts";

test("accepts platform-style session ids", () => {
  assert.equal(isHarnessSessionId("ses_ba834aa641e7"), true);
});

test("rejects invalid session ids", () => {
  assert.equal(isHarnessSessionId("ses_../evil"), false);
  assert.equal(isHarnessSessionId("conv_abc"), false);
});