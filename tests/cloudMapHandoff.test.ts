import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCloudMapHandoffSearch,
  isCloudMapHandoffQuery,
  parseCloudMapHandoff,
} from "../shared/cloudmapHandoff.ts";

const token = "eyJhbGciOiJIUzM4NCJ9.eyJzdWIiOiJhZG1pbiIsInVzZXJuYW1lIjoiYWRtaW4iLCJyb2xlcyI6WyJ1c2VyIiwiYWRtaW4iXSwiaWF0IjoxNzk4MTA0MzMwLCJleHAiOjE3OTg3MDkxMzB9.L7TZRv8lRZ0d9YfFmTe4QstNxMWvvplFbxHnB4fHOut0ynjHGPnF-7QXQd9Z8SQ_";
const query = `anomalyIds=d699f129d9174e29be810284a963ee98%2C05d9fe0e5b0a46d49bb59c7bc3a2c5bf%2Cbf1e0c806e5944378c21371ea7565afb&token=${token}&userId=admin&username=admin&systemId=&subjectId=&businessScopeId=&permissions=`;

test("解析云图跳转真实链接：三个异常 ID、用户与 JWT 载荷", () => {
  assert.equal(isCloudMapHandoffQuery(query), true);
  assert.equal(isCloudMapHandoffQuery("?error=login&systemId="), false);
  const result = parseCloudMapHandoff(query, { expectedSystemId: "cloudmap" });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.params.anomalyIds, [
    "d699f129d9174e29be810284a963ee98",
    "05d9fe0e5b0a46d49bb59c7bc3a2c5bf",
    "bf1e0c806e5944378c21371ea7565afb",
  ]);
  assert.equal(result.params.token, token);
  assert.equal(result.params.userId, "admin");
  assert.equal(result.params.username, "admin");
  assert.equal(result.params.systemId, "");
  assert.deepEqual(result.params.permissions, []);
  assert.equal(result.claims?.sub, "admin");
  assert.deepEqual(result.claims?.roles, ["user", "admin"]);
  assert.equal(result.warnings.length, 0);
});

test("参数校验：异常 ID、令牌、来源系统与用户标识", () => {
  assert.equal(parseCloudMapHandoff(`?token=${token}&userId=admin`).ok, false);
  assert.equal(parseCloudMapHandoff("?anomalyIds=abc&userId=admin").ok, false);
  assert.equal(parseCloudMapHandoff(`?anomalyIds=abc&token=not-a-jwt&userId=admin`).ok, false);
  // userId/username 为空时允许从 JWT 载荷的 sub/username 回退
  const fallback = parseCloudMapHandoff(`?anomalyIds=abc&token=${token}`);
  assert.equal(fallback.ok, true);
  if (fallback.ok) assert.equal(fallback.params.userId, "admin");
  const wrong = parseCloudMapHandoff(`?anomalyIds=abc&token=${token}&userId=admin&systemId=other`, { expectedSystemId: "cloudmap" });
  assert.equal(wrong.ok, false);
  if (!wrong.ok) assert.match(wrong.error, /不是云图系统/);
});

test("去重、权限解析与查询串重建", () => {
  const raw = `anomalyIds=AN-01,AN-01,AN-02&token=${token}&permissions=view,execute&businessScopeId=scope-1&subjectId=subject-1&systemId=cloudmap`;
  const parsed = parseCloudMapHandoff(raw, { expectedSystemId: "cloudmap" });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.params.anomalyIds, ["AN-01", "AN-02"]);
  assert.deepEqual(parsed.params.permissions, ["view", "execute"]);
  assert.equal(parsed.params.businessScopeId, "scope-1");
  assert.equal(parsed.params.subjectId, "subject-1");
  const rebuilt = buildCloudMapHandoffSearch(raw);
  assert.equal(new URLSearchParams(rebuilt).get("permissions"), "view,execute");
  assert.equal(new URLSearchParams(rebuilt).get("token"), token);
});

test("完整 URL 字符串也能解析跳转参数", () => {
  const fullUrl = `http://192.168.52.43:7104/?${query}`;
  assert.equal(isCloudMapHandoffQuery(fullUrl), true);
  assert.equal(buildCloudMapHandoffSearch(fullUrl), buildCloudMapHandoffSearch(query));
  const parsed = parseCloudMapHandoff(fullUrl, { expectedSystemId: "cloudmap" });
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.params.anomalyIds.length, 3);
});
