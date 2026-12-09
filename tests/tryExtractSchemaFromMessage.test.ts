import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  findLatestSchemaCandidateInMessages,
  findLatestSchemaInMessages,
} from "../src/agent/tryExtractSchemaFromMessage.ts";

const INVALID_SCHEMA = JSON.stringify(
  {
    version: "1.0",
    layout: { type: "grid", columns: 12, gap: 8 },
    components: [
      {
        id: "bad-metric",
        type: "metric-card",
        props: { title: "x", valuePath: "satelliteOverview.not_a_field" },
      },
    ],
  },
  null,
  2,
);

describe("findLatestSchemaCandidateInMessages", () => {
  test("校验失败仍返回 JSON 文本", () => {
    const candidate = findLatestSchemaCandidateInMessages([
      { role: "user", content: "生成页面" },
      { role: "assistant", content: `\`\`\`json\n${INVALID_SCHEMA}\n\`\`\`` },
    ]);
    assert.ok(candidate);
    assert.equal(candidate.schemaText, INVALID_SCHEMA);
    assert.equal(candidate.parseResult.success, false);
    assert.ok(candidate.parseResult.errors.length > 0);
  });

  test("findLatestSchemaInMessages 仅在通过校验时返回", () => {
    const onlyInvalid = findLatestSchemaInMessages([
      { role: "assistant", content: `\`\`\`json\n${INVALID_SCHEMA}\n\`\`\`` },
    ]);
    assert.equal(onlyInvalid, undefined);
  });
});