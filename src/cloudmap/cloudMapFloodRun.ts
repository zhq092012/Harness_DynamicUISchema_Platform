import { reactive, ref } from "vue";
import { z } from "zod";
import { floodDatasetVersion, floodObservations } from "@/cloudmap/cloudMapFloodFixtures";
import type { DemoQuerySnapshot } from "@/cloudmap/cloudMapDemoPreparation";

export const floodRunStorageKey = "harness-component-demo:cloudmap-flood-runs-v1";
export const floodRunContract = {
  stages: [
    { id: "impact", title: "影响摘要", field: "summary" },
    { id: "resources", title: "资源协调", field: "resource" },
    { id: "review", title: "复核结论", field: "review" },
  ],
} as const;

const stageId = z.enum(["impact", "resources", "review"]);
const event = z.object({
  type: z.enum(["run_created", "step_started", "step_done", "step_error", "run_paused", "run_done"]),
  at: z.number(),
  stage: stageId.optional(),
});
const observationId = z.string().refine((id) => floodObservations.some((item) => item.id === id));
const output = z.object({
  stage: stageId, entries: z.array(z.object({ observationId, text: z.string() })).min(1),
});
const runSchema = z.object({
  id: z.string(), topicId: z.string(), topicName: z.string(), querySnapshotId: z.string(),
  observationIds: z.array(observationId).min(1), outputs: z.array(output), events: z.array(event),
  failResourcesOnce: z.boolean(), failure: z.object({ stage: stageId, message: z.string() }).nullable(),
}).refine((run) => run.outputs.every((item, index) => item.stage === floodRunContract.stages[index]?.id
  && item.entries.length === run.observationIds.length
  && item.entries.every((entry, i) => entry.observationId === run.observationIds[i]))
  && (!run.failure || run.failure.stage === floodRunContract.stages[run.outputs.length]?.id));

const storedRuns = z.object({ version: z.literal(1), runs: z.record(z.string(), z.unknown()) });
export type FloodRun = z.infer<typeof runSchema>;
export type FloodRunEvent = z.infer<typeof event>;
type Playback = { mode: "manual" | "auto" | "stopping"; stage: FloodRunEvent["stage"]; startedAt: number };

function restoreRuns(raw: string | null): Record<string, FloodRun> {
  try {
    const { runs } = storedRuns.parse(JSON.parse(raw ?? "null"));
    return Object.fromEntries(Object.entries(runs).flatMap(([id, value]) => {
      const parsed = runSchema.safeParse(value);
      return parsed.success && parsed.data.id === id ? [[id, parsed.data]] : [];
    }));
  } catch {
    return {};
  }
}

export function floodInputIds(snapshot: DemoQuerySnapshot | undefined, selected: string[]) {
  if (snapshot?.datasetVersion !== floodDatasetVersion || snapshot.status !== "success") return [];
  return floodObservations.filter(({ id }) => snapshot.anomalyIds.includes(id) && selected.includes(id)).map(({ id }) => id);
}

export function useCloudMapFloodRuns(
  saved: string | null,
  save: (value: string) => void,
  wait = () => new Promise<void>((resolve) => setTimeout(resolve, 900)),
) {
  const runs = reactive(restoreRuns(saved));
  const playback = reactive<Partial<Record<string, Playback>>>({});
  const storageError = ref(false);
  let disposed = false;

  function persist() {
    try {
      save(JSON.stringify({ version: 1, runs }));
      storageError.value = false;
    } catch {
      storageError.value = true;
    }
  }

  function current(snapshot: DemoQuerySnapshot | undefined) {
    if (snapshot?.datasetVersion !== floodDatasetVersion) return undefined;
    return Object.values(runs).find((run) => run.topicId === snapshot.topicId && run.querySnapshotId === snapshot.id);
  }

  function start(snapshot: DemoQuerySnapshot, selected: string[], simulateFailure: boolean) {
    const existing = current(snapshot);
    if (existing) return existing;
    const observationIds = floodInputIds(snapshot, selected);
    if (!observationIds.length) return undefined;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    runs[id] = {
      id, topicId: snapshot.topicId, topicName: snapshot.topic.name, querySnapshotId: snapshot.id,
      observationIds, outputs: [], failure: null, failResourcesOnce: simulateFailure,
      events: [{ type: "run_created", at: Date.now() }],
    };
    persist();
    return runs[id];
  }

  async function advance(id: string, mode: "manual" | "auto") {
    if (!Object.hasOwn(runs, id) || playback[id] || disposed) return;
    const run = runs[id];
    let step = floodRunContract.stages[run.outputs.length];
    if (!step || (run.failure && mode === "auto")) return;
    const active = reactive<Playback>({ mode, stage: step.id, startedAt: Date.now() });
    playback[id] = active;
    try {
      while (step) {
        active.stage = step.id;
        active.startedAt = Date.now();
        await wait();
        if (disposed) return;
        run.events.push({ type: "step_started", stage: step.id, at: active.startedAt });
        if (step.id === "resources" && run.failResourcesOnce) {
          run.failResourcesOnce = false;
          run.failure = { stage: step.id, message: "模拟资源台账暂不可用。已保存影响摘要，可重试本阶段。" };
          run.events.push({ type: "step_error", stage: step.id, at: Date.now() });
          persist();
          return;
        }
        const { id: stage, field } = step;
        run.outputs.push({ stage, entries: run.observationIds.map((observationId) => ({
          observationId, text: floodObservations.find((item) => item.id === observationId)![field],
        })) });
        run.failure = null;
        run.events.push({ type: "step_done", stage, at: Date.now() });
        step = floodRunContract.stages[run.outputs.length];
        if (!step) run.events.push({ type: "run_done", at: Date.now() });
        else if (active.mode === "stopping") run.events.push({ type: "run_paused", at: Date.now() });
        persist();
        if (active.mode !== "auto") return;
      }
    } finally {
      delete playback[id];
    }
  }

  function stop(id: string) {
    const active = playback[id];
    if (active?.mode === "auto") active.mode = "stopping";
  }

  return { current, start, advance, stop, playback, storageError, dispose: () => { disposed = true; } };
}
