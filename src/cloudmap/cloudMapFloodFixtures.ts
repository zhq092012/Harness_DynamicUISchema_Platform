import type { DemoObservation } from "@/cloudmap/cloudMapDemo";

export const floodDatasetVersion = "flood-tabletop-20260228-v1";
export const floodWindow = { start: "2026-02-28T08:00:00.000Z", end: "2026-02-28T09:00:00.000Z" };
export const floodBounds = { west: 120.43, south: 23.59, east: 120.57, north: 23.71 };

type FloodObservation = DemoObservation & {
  category: string;
  keywords: string[];
  observedAt: { start: string; end: string };
  resource: string;
  review: string;
};

export const floodObservations: FloodObservation[] = [
  {
    id: "FLOOD-ROAD-01", name: "低洼道路模拟积水", type: "道路通行", category: "道路通行",
    regionId: "FLOOD-DEMO", coordinate: [120.48, 23.63], keywords: ["道路", "积水"],
    observedAt: { start: "2026-02-28T08:05:00.000Z", end: "2026-02-28T08:28:00.000Z" },
    window: "08:05–08:28 UTC", source: "虚构演练 / 道路巡查记录", equipment: ["巡查记录终端"],
    summary: "虚构巡查记录显示，一处低洼道路有积水，两条模拟通行记录标记为待确认。",
    resource: "在演练台账中登记道路状态，分配模拟巡查记录复核任务。",
    review: "复核巡查更新时间及积水是否消退，确认前保留待复核标记。",
    segments: [[
      { time: Date.UTC(2026, 1, 28, 8, 5), coordinate: [120.48, 23.63] },
      { time: Date.UTC(2026, 1, 28, 8, 28), coordinate: [120.50, 23.64] },
    ]],
  },
  {
    id: "FLOOD-SHELTER-01", name: "临时安置点登记缺口", type: "安置保障", category: "安置保障",
    regionId: "FLOOD-DEMO", coordinate: [120.53, 23.67], keywords: ["安置", "登记"],
    observedAt: { start: "2026-02-28T08:15:00.000Z", end: "2026-02-28T08:40:00.000Z" },
    window: "08:15–08:40 UTC", source: "虚构演练 / 安置点登记表", equipment: ["登记终端"],
    summary: "虚构安置点的两份登记表更新时间不同，剩余容量标为待核实。",
    resource: "在演练台账中合并登记表，分配模拟物资与容量复核任务。",
    review: "比较两份登记表的更新时间，确认前保持容量未知。",
  },
];
