/**
 * 云图 → 智能体 UI 平台跳转参数协议。
 *
 * 云图跳转链接示例：
 * /?anomalyIds=id1,id2&token=<JWT>&userId=admin&username=admin&systemId=&subjectId=&businessScopeId=&permissions=
 *
 * 安全约定：token 的签名由云图后端负责校验，本平台只做参数完整性、格式与
 * 业务语义校验，并解析 JWT 载荷中的用户线索（不验签、不据此授予权限）。
 * 平台访问权限仍完全由本平台已登录的业务会话决定。
 */

export const CLOUDMAP_HANDOFF_KEYS = [
  "anomalyIds", "token", "userId", "username",
  "systemId", "subjectId", "businessScopeId", "permissions",
] as const;

export type CloudMapHandoffKey = (typeof CLOUDMAP_HANDOFF_KEYS)[number];

export type CloudMapHandoffParams = {
  anomalyIds: string[];
  token: string;
  userId: string;
  username: string;
  systemId: string;
  subjectId: string;
  businessScopeId: string;
  permissions: string[];
};

export type CloudMapHandoffClaims = {
  sub?: string;
  username?: string;
  roles?: string[];
  iat?: number;
  exp?: number;
  [key: string]: unknown;
};

export type CloudMapHandoffParseResult =
  | { ok: true; params: CloudMapHandoffParams; claims: CloudMapHandoffClaims | null; warnings: string[] }
  | { ok: false; error: string };

export type CloudMapHandoffAnomaly = {
  id: string;
  source: string;
  time: string;
  object: string;
  desc: string;
};

export type CloudMapHandoffPayload = {
  anomalyIds: string[];
  userId: string;
  username: string;
  systemId: string;
  subjectId: string;
  businessScopeId: string;
  permissions: string[];
  claims: CloudMapHandoffClaims | null;
  warnings: string[];
  /** detailStatus=unconfigured 时 anomalies 为 ID 占位，等待云图异常详情接口接入。 */
  detailStatus: "ready" | "unconfigured" | "partial";
  anomalies: CloudMapHandoffAnomaly[];
};

const ANOMALY_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const JWT_PART = /^[A-Za-z0-9_-]+$/;
const MAX_ANOMALY_IDS = 100;
const PERMISSION_CHARS = /^[A-Za-z0-9_.:-]{1,64}$/;

function readValue(source: URLSearchParams | Record<string, unknown>, key: string): string {
  if (source instanceof URLSearchParams) return source.get(key) ?? "";
  const value = source[key];
  return typeof value === "string" ? value : Array.isArray(value) && typeof value[0] === "string" ? value[0] : "";
}

/** 支持完整 URL、带 ? 的查询串或纯查询串。 */
function toSearchParams(input: string | URLSearchParams | Record<string, unknown>): URLSearchParams | Record<string, unknown> {
  if (typeof input !== "string") return input;
  const trimmed = input.trim();
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(trimmed)) {
    try { return new URL(trimmed).searchParams; } catch { return new URLSearchParams(); }
  }
  const question = trimmed.indexOf("?");
  return new URLSearchParams(question >= 0 ? trimmed.slice(question + 1) : trimmed);
}

/** 判断当前地址是否携带云图跳转的核心参数（anomalyIds 或 token）。 */
export function isCloudMapHandoffQuery(input: string | URLSearchParams | Record<string, unknown>): boolean {
  const source = toSearchParams(input);
  return Boolean(readValue(source, "anomalyIds").trim() || readValue(source, "token").trim());
}

/** 提取云图跳转参数组成新的查询串，用于登录/回调/退出时保留现场。 */
export function buildCloudMapHandoffSearch(input: string | URLSearchParams | Record<string, unknown>): string {
  const source = toSearchParams(input);
  const result = new URLSearchParams();
  for (const key of CLOUDMAP_HANDOFF_KEYS) {
    const value = readValue(source, key).trim();
    if (value) result.set(key, value);
  }
  return result.toString();
}

/** 解析并校验跳转参数。expectedSystemId 非空时会校验 systemId 是否指向云图系统。 */
export function parseCloudMapHandoff(
  input: string | URLSearchParams | Record<string, unknown>,
  options: { expectedSystemId?: string } = {},
): CloudMapHandoffParseResult {
  const source = toSearchParams(input);
  const warnings: string[] = [];

  const rawIds = readValue(source, "anomalyIds").trim();
  const seen = new Set<string>();
  const anomalyIds: string[] = [];
  for (const raw of rawIds.split(",")) {
    const id = raw.trim();
    if (!id) continue;
    if (!ANOMALY_ID.test(id)) return { ok: false, error: `异常 ID 格式无效：${id.slice(0, 40)}` };
    if (seen.has(id)) continue;
    seen.add(id);
    anomalyIds.push(id);
  }
  if (!anomalyIds.length) return { ok: false, error: "缺少有效的异常 ID（anomalyIds）" };
  if (anomalyIds.length > MAX_ANOMALY_IDS) {
    return { ok: false, error: `异常 ID 数量超过上限（${MAX_ANOMALY_IDS}）` };
  }

  const token = readValue(source, "token").trim();
  if (!token) return { ok: false, error: "缺少跳转令牌（token）" };
  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every(part => JWT_PART.test(part))) {
    return { ok: false, error: "跳转令牌（token）格式无效" };
  }
  let claims: CloudMapHandoffClaims | null = null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const decoded = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
      claims = decoded as CloudMapHandoffClaims;
    }
  } catch {
    warnings.push("跳转令牌载荷无法解析，已按参数字段继续处理");
  }
  if (!claims) warnings.push("跳转令牌载荷为空，已按参数字段继续处理");

  const systemId = readValue(source, "systemId").trim();
  const expected = options.expectedSystemId?.trim();
  if (expected && systemId && systemId !== expected) {
    return { ok: false, error: `跳转来源系统（${systemId}）不是云图系统（${expected}）` };
  }

  const userId = readValue(source, "userId").trim() || (typeof claims?.sub === "string" ? claims.sub.trim() : "");
  const username = readValue(source, "username").trim()
    || (typeof claims?.username === "string" ? claims.username.trim() : "");
  if (!userId && !username) return { ok: false, error: "缺少用户标识（userId / username）" };

  const rawPermissions = readValue(source, "permissions").trim();
  const permissions: string[] = [];
  if (rawPermissions) {
    let items: unknown = rawPermissions;
    if (rawPermissions.startsWith("[")) {
      try { items = JSON.parse(rawPermissions); } catch { items = rawPermissions.split(","); }
    } else {
      items = rawPermissions.split(",");
    }
    const list = Array.isArray(items) ? items : [items];
    for (const item of list) {
      const value = String(item ?? "").trim();
      if (value && PERMISSION_CHARS.test(value) && !permissions.includes(value)) permissions.push(value);
    }
    if (list.length > 0 && !permissions.length) warnings.push("permissions 参数格式无效，已忽略");
  }

  return {
    ok: true,
    params: {
      anomalyIds,
      token,
      userId,
      username,
      systemId,
      subjectId: readValue(source, "subjectId").trim(),
      businessScopeId: readValue(source, "businessScopeId").trim(),
      permissions,
    },
    claims,
    warnings,
  };
}

/** 将跳转参数整理成不泄露 token 的日志摘要。 */
export function handoffSummary(params: CloudMapHandoffParams): Record<string, unknown> {
  return {
    anomalyIds: params.anomalyIds,
    userId: params.userId,
    username: params.username,
    systemId: params.systemId,
    subjectId: params.subjectId,
    businessScopeId: params.businessScopeId,
    permissions: params.permissions,
  };
}
