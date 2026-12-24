export type BusinessSessionView = {
  debug?: boolean;
  root?: boolean;
  rootHint?: boolean;
  mode: "business" | "demo";
  system: { id: string; label: string } | null;
  permissions: string[];
  cloudmapSystemId?: string;
  systems: Array<{ id: string; label: string; loginType: "oidc" | "handoff" | "password" }>;
};

export async function businessFetch(input: RequestInfo | URL, options?: RequestInit): Promise<Response> {
  const result = await fetch(input, { ...options, credentials: "same-origin", cache: "no-store" });
  if (result.status === 401) window.dispatchEvent(new Event("business-session-expired"));
  return result;
}

export async function businessJson<T>(path: string, options?: RequestInit): Promise<T> {
  const result = await businessFetch(path, options);
  if (!result.ok) {
    const body = await result.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? `业务请求失败（${result.status}）`);
  }
  return result.json() as Promise<T>;
}
