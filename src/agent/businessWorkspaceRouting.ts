import type { BusinessSessionView } from "@/cloudmap/businessApi";

/** 业务系统按系统标识路由，避免将未来接入的业务一律当成云图。 */
export function resolveBusinessWorkspace(session: BusinessSessionView): "ui-engine" | "cloudmap" | "unconfigured" {
  if (session.debug || !session.system) return "ui-engine";
  if (session.cloudmapSystemId) return session.system.id === session.cloudmapSystemId ? "cloudmap" : "unconfigured";
  // 兼容未配置云图 ID 的旧版单业务部署，不在多系统部署中猜测身份。
  if (session.systems.length === 1 && session.systems[0].id === session.system.id) return "cloudmap";
  return "unconfigured";
}
