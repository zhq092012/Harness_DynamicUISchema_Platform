import assert from "node:assert/strict";
import test from "node:test";
import { setDemoBatch, runDemoStage, selectDemoArtifact } from "../src/cloudmap/cloudMapDemo";
import { buildDemoDocument } from "../src/cloudmap/cloudMapDemoDocuments";
import { packCloudMapDemoDocx } from "../src/cloudmap/exportCloudMapDemoDocx";
import { floodInputIds, useCloudMapFloodRuns } from "../src/cloudmap/cloudMapFloodRun";
import {
  addDemoTopic, createBattlefield, executeDemoQuery, loadDemoBattlefield, loadFloodBattlefield, prepareDemoQuery,
  restoreDemoPreparation, splitDemoTags, validDemoBounds,
} from "../src/cloudmap/cloudMapDemoPreparation";

function example() {
  const store = restoreDemoPreparation(null, null);
  const area = store.battlefields[0];
  loadDemoBattlefield(area);
  return { store, area, buoy: area.topics[0], survey: area.topics[1] };
}

test("旧存档中的重复铁穹与洪涝战场归一为两个 SDK 案例", () => {
  const store = restoreDemoPreparation(null, null);
  const ironDome = store.battlefields[0];
  ironDome.locked = { at: new Date().toISOString(),
    window: { start: "2026-02-28T08:00:00.000Z", end: "2026-02-28T09:00:00.000Z" } };
  const duplicate = { ...ironDome, id: "duplicate-iron-dome", locked: null,
    topics: ironDome.topics.map((topic) => ({ ...topic, id: `${topic.id}-dup`, battlefieldId: "duplicate-iron-dome" })) };
  const flood = createBattlefield();
  loadFloodBattlefield(flood);
  const saved = JSON.stringify({ ...store, battlefields: [duplicate, flood, ironDome], current: flood.id });
  const restored = restoreDemoPreparation(saved, null);
  assert.deepEqual(restored.battlefields.map((area) => [area.presetId, area.name]), [
    ["japan_exercise", "铁穹-2026 IRON DOME（演习虚构）· 蓝方=日美 / 红方=朝鲜（防御）"],
    ["epic_roar", "史诗怒吼 EPIC ROAR（演习虚构）· 蓝方=美以 / 红方=伊朗（防御）"],
  ]);
  assert.equal(restored.battlefields.some((area) => area.scenario === "flood"), false);
  assert.equal(restored.current, ironDome.id);
  assert.equal(restored.legacy, null);
});

test("洪涝主题独立运行，暂停在阶段边界，刷新恢复后可重试并完成报告", async () => {
  const store = restoreDemoPreparation(null, null);
  const area = store.battlefields[0];
  loadFloodBattlefield(area);
  const noMatch = addDemoTopic(area)!;
  Object.assign(noMatch, { name: "无数据", purpose: "验证空结果", keywords: ["不匹配"] });
  const snapshots = area.topics.map((topic) => prepareDemoQuery(store, area, topic.id).run.snapshot);
  const [road, shelter, empty] = snapshots;
  await Promise.all(snapshots.map((snapshot) => executeDemoQuery(snapshot)));
  assert.deepEqual(road.anomalyIds, ["FLOOD-ROAD-01"]);
  assert.deepEqual(shelter.anomalyIds, ["FLOOD-SHELTER-01"]);
  assert.equal(empty.status, "empty");
  assert.deepEqual(floodInputIds(road, shelter.anomalyIds), []);

  let saved: string | null = null;
  let finishStage!: () => void;
  const save = (value: string) => { saved = value; };
  const controller = useCloudMapFloodRuns(saved, save, () => new Promise<void>((resolve) => { finishStage = resolve; }));
  assert.equal(controller.start(empty, road.anomalyIds, false), undefined);
  assert.equal(controller.start(road, [], false), undefined);
  const selected = [...road.anomalyIds];
  const run = controller.start(road, selected, true)!;
  selected.pop();
  assert.deepEqual(run.observationIds, road.anomalyIds);
  assert.equal(controller.start(road, road.anomalyIds, false)?.id, run.id);

  const advancing = controller.advance(run.id, "auto");
  await controller.advance(run.id, "manual");
  const other = controller.start(shelter, shelter.anomalyIds, false)!;
  assert.notEqual(other.id, run.id);
  assert.equal(controller.current(shelter)?.id, other.id);
  controller.stop(run.id);
  assert.equal(controller.playback[run.id]?.mode, "stopping");
  assert.equal(run.outputs.length, 0);
  finishStage();
  await advancing;
  assert.deepEqual(run.outputs.map(({ stage }) => stage), ["impact"]);
  assert.equal(run.events.at(-1)?.type, "run_paused");
  assert.equal(other.outputs.length, 0);

  const resumed = useCloudMapFloodRuns(saved, save, () => Promise.resolve());
  const restored = resumed.current(road)!;
  assert.equal(restored.id, run.id);
  assert.equal(restored.querySnapshotId, road.id);
  assert.deepEqual(restored.observationIds, road.anomalyIds);
  assert.equal(resumed.current(shelter)?.id, other.id);
  assert.equal(resumed.playback[run.id], undefined);
  await resumed.advance(run.id, "manual");
  assert.equal(restored.failure?.stage, "resources");
  assert.deepEqual(restored.outputs, run.outputs);
  assert.equal(restored.events.some(({ type }) => type === "run_done"), false);
  await resumed.advance(run.id, "manual");
  assert.equal(restored.failure, null);
  await resumed.advance(run.id, "auto");
  assert.deepEqual(restored.outputs.map(({ stage }) => stage), ["impact", "resources", "review"]);
  assert.equal(restored.events.at(-1)?.type, "run_done");
  assert.ok(restored.outputs.every(({ entries }) => entries[0].observationId === road.anomalyIds[0]));
});

test("主题共享锁定的战场时间，但各自查询、勾选、执行和恢复", async () => {
  const { store, area, buoy, survey } = example();
  area.timeRange.mode = "recent";
  area.timeRange.recent = { amount: 1, unit: "hour" };
  const first = prepareDemoQuery(store, area, buoy.id, Date.UTC(2026, 1, 28, 9));
  const second = prepareDemoQuery(store, area, survey.id, Date.UTC(2026, 2, 1, 10));
  assert.equal(addDemoTopic(area), undefined);
  assert.deepEqual(first.run.snapshot.battlefield.locked, second.run.snapshot.battlefield.locked);
  assert.equal(second.run.snapshot.window.start, "2026-02-28T08:00:00.000Z");
  assert.notEqual(first.run.snapshot.id, second.run.snapshot.id);
  assert.deepEqual(first.run.analysis.batch, []);
  await Promise.all([executeDemoQuery(first.run.snapshot), executeDemoQuery(second.run.snapshot)]);
  assert.deepEqual(first.run.snapshot.anomalyIds, ["AN-DEMO-01", "AN-DEMO-02"]);
  assert.deepEqual(second.run.snapshot.anomalyIds, ["AN-DEMO-03", "AN-DEMO-04"]);
  assert.equal(prepareDemoQuery(store, area, buoy.id).created, false);
  const { analysis, snapshot } = first.run;
  setDemoBatch(analysis, snapshot.anomalyIds[0], true);
  const [result] = runDemoStage(analysis, 0, snapshot.id);
  assert.equal(result.querySnapshotId, snapshot.id);
  assert.deepEqual(second.run.analysis.batch, []);
  assert.deepEqual(second.run.analysis.artifacts, []);
  const restored = restoreDemoPreparation(JSON.stringify(store), null);
  assert.equal(restored.battlefields[0].selectedTopicId, survey.id);
  assert.deepEqual(restored.runs[0].analysis.batch, [snapshot.anomalyIds[0]]);
  assert.equal(restored.runs[0].analysis.artifacts[0].ref, result.ref);
});

test("失败重试复用快照，查询无结果仍保持锁定", async () => {
  const { store, area, buoy, survey } = example();
  survey.keywords = ["不存在的演示标签"];
  const { run } = prepareDemoQuery(store, area, buoy.id);
  await executeDemoQuery(run.snapshot, true);
  assert.equal(run.snapshot.status, "error");
  run.snapshot.attempt++;
  run.snapshot.status = "loading";
  await executeDemoQuery(run.snapshot);
  assert.equal(prepareDemoQuery(store, area, buoy.id).run.snapshot.id, run.snapshot.id);
  assert.equal(run.snapshot.status, "success");
  const second = prepareDemoQuery(store, area, survey.id);
  await executeDemoQuery(second.run.snapshot);
  assert.equal(second.run.snapshot.status, "empty");
  assert.ok(area.locked);
});

test("无效边界和未完成主题在提交前保留草稿", () => {
  const { store, area, buoy } = example();
  area.bounds.west = area.bounds.east;
  assert.equal(validDemoBounds(area.bounds), null);
  assert.throws(() => prepareDemoQuery(store, area, buoy.id), /合法经纬度/);
  assert.equal(area.locked, null);
  area.bounds.west = -34;
  addDemoTopic(area);
  assert.throws(() => prepareDemoQuery(store, area, buoy.id), /所有主题/);
  assert.equal(store.runs.length, 0);
  assert.deepEqual(splitDemoTags(" 浮标，巡检, 浮标 , "), ["浮标", "巡检"]);
});

test("同一主题从查询走到评估，三份文书引用同一快照", async () => {
  const { store, area, buoy } = example();
  const { run } = prepareDemoQuery(store, area, buoy.id);
  await executeDemoQuery(run.snapshot);
  const { analysis, snapshot } = run;
  for (const id of snapshot.anomalyIds) setDemoBatch(analysis, id, true);
  for (let step = 0; step <= 6; step++) {
    const outputs = runDemoStage(analysis, step, snapshot.id);
    assert.ok(outputs.length, `第 ${step + 1} 步没有产物`);
    if (step === 3) selectDemoArtifact(analysis, outputs[0], true);
    if (step >= 4) {
      const document = buildDemoDocument(outputs[0], analysis.artifacts, snapshot);
      const table = document.sections[0].blocks.find((block) => block.type === "table" && block.caption.includes("查询"));
      assert.ok(table?.type === "table");
      assert.ok(table.rows.some(([name, value]) => name === "主题" && value === buoy.name));
      assert.ok(table.rows.some(([, value]) => value === snapshot.id));
      const bytes = Buffer.from(await (await packCloudMapDemoDocx(document)).arrayBuffer());
      assert.equal(bytes.subarray(0, 4).toString("hex"), "504b0304");
      assert.ok(bytes.includes(Buffer.from("word/document.xml")));
    }
  }
});
