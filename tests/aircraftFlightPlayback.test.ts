import assert from "node:assert/strict";
import test from "node:test";
import { connectFlightDataSource, validateDataset } from "../src/components/aircraft-attitude/flightDataSource";
import { makeMockFlight } from "../src/components/aircraft-attitude/mockFlightData";
import type { AircraftFlightSample } from "../src/components/aircraft-attitude/types";
import { useAircraftState } from "../src/components/aircraft-attitude/useAircraftState";
import { useFlightPlayback } from "../src/components/aircraft-attitude/useFlightPlayback";

test("play, pause, rate, loop and reset use one elapsed-time clock", () => {
  let now = 0;
  let callback: FrameRequestCallback | undefined;
  let id = 0;
  const playback = useFlightPlayback(() => 1000, () => true, {
    now: () => now,
    request: next => { assert.equal(callback, undefined); callback = next; return ++id; },
    cancel: () => { callback = undefined; },
  });
  function advance(ms: number) {
    now += ms;
    const next = callback;
    callback = undefined;
    next?.(now);
  }
  playback.play();
  playback.play();
  advance(110);
  assert.equal(playback.currentTime.value, 110);
  playback.setPlaybackRate(2);
  advance(71);
  assert.equal(playback.currentTime.value, 252);
  playback.pause();
  advance(100);
  assert.equal(playback.currentTime.value, 252);
  playback.seek(980);
  playback.loop.value = true;
  playback.play();
  advance(30);
  assert.equal(playback.currentTime.value, 40);
  playback.loop.value = false;
  advance(800);
  assert.equal(playback.currentTime.value, 1000);
  assert.equal(playback.isPlaying.value, false);
  playback.reset();
  assert.equal(playback.currentTime.value, 0);
  playback.setPlaybackRate(NaN);
  assert.equal(playback.playbackRate.value, 2);
});

test("manual mode records valid edits, preserves the Mock track and restores its time", () => {
  const state = useAircraftState();
  state.playback.seek(1111);
  const initial = state.current.value.sample;
  state.step(1);
  assert.equal(state.playback.currentTime.value, 1200);
  state.step(-1);
  assert.equal(state.playback.currentTime.value, 1100);
  state.playback.seek(1111);
  state.setMode("manual");
  assert.equal(state.playback.isPlaying.value, false);
  assert.equal(state.updateParameter("pitch", 38), true);
  assert.equal(state.updateParameter("heading", 360), true);
  assert.equal(state.updateParameter("latitude", 91), false);
  assert.equal(state.updateParameter("speed", NaN), false);
  assert.equal(state.current.value.sample.attitude.heading, 0);
  assert.equal(state.current.value.sample.attitude.pitch, 38);
  assert.equal(state.manualRecords.value.length, 3);
  state.setMode("mock");
  assert.equal(state.playback.currentTime.value, 1111);
  assert.deepEqual(state.current.value.sample, initial);
});

test("external validation checks chronology, values and does not mutate callers' samples", () => {
  const base = makeMockFlight();
  const [a, b] = base.samples;
  assert.throws(() => validateDataset({ ...base, samples: [b, a] }));
  assert.throws(() => validateDataset({ ...base, samples: [a, a] }));
  assert.throws(() => validateDataset({ ...base, samples: [{ ...a, speed: Infinity }] }));
  const newSample = { ...a, attitude: { ...a.attitude, heading: 360 } };
  const validated = validateDataset({ ...base, samples: [newSample] });
  assert.equal(newSample.attitude.heading, 360);
  assert.equal(validated.samples[0].attitude.heading, 0);
  const state = useAircraftState();
  state.setDataset(base);
  state.setMode("external");
  state.setSample({ ...b, speed: 222 });
  assert.equal(state.current.value.sample.speed, 222);
  assert.equal(state.chartSamples.value.length, 1);
  state.setMode("mock");
  assert.notEqual(state.current.value.sample.speed, 222);
});

test("external subscription is disposed exactly once and late data is ignored", async () => {
  let send: ((sample: AircraftFlightSample) => void) | undefined;
  let stopCount = 0;
  let disposeCount = 0;
  let sampleCount = 0;
  const dataset = makeMockFlight("level");
  const stop = connectFlightDataSource({
    load: async () => dataset,
    subscribe(listener) { send = listener; return () => { stopCount++; }; },
    dispose() { disposeCount++; },
  }, () => {}, () => { sampleCount++; }, error => { throw error; });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.ok(send);
  send(dataset.samples[0]);
  stop();
  stop();
  send(dataset.samples[0]);
  assert.deepEqual([sampleCount, stopCount, disposeCount], [1, 1, 1]);
});

test("closing before an asynchronous dataset arrives does not subscribe", async () => {
  let finish: ((dataset: ReturnType<typeof makeMockFlight>) => void) | undefined;
  const stop = connectFlightDataSource({
    load: () => new Promise(resolve => { finish = resolve; }),
    subscribe() { assert.fail("subscription after disposal"); },
  }, () => assert.fail("dataset delivered after disposal"), () => {}, error => { throw error; });
  await Promise.resolve();
  stop();
  finish?.(makeMockFlight());
  await new Promise<void>(resolve => setImmediate(resolve));
});
