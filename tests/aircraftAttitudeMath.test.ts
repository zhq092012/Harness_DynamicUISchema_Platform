import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import {
  degreesToRadians, eulerToQuaternion, interpolateAttitude, interpolatePosition, normalizeHeading,
  normalizeRoll, quaternionToEuler, radiansToDegrees, sampleAt,
} from "../src/components/aircraft-attitude/attitudeMath";
import { nedToEnu, nedToThree } from "../src/components/aircraft-attitude/coordinateTransform";
import { makeMockFlight } from "../src/components/aircraft-attitude/mockFlightData";

const zero = { heading: 0, pitch: 0, roll: 0 };
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} ≠ ${expected}`);
function assertVector(actual: Vector3, expected: [number, number, number]) {
  actual.toArray().forEach((value, axis) => close(value, expected[axis]));
}

test("angle units and heading/roll normalization", () => {
  close(degreesToRadians(180), Math.PI);
  close(radiansToDegrees(Math.PI / 2), 90);
  assert.equal(normalizeHeading(-1), 359);
  assert.equal(normalizeHeading(360), 0);
  assert.equal(normalizeRoll(181), -179);
});

test("zero, positive and negative attitude axes map FRD into NED", () => {
  const north = new Vector3(1, 0, 0);
  const right = new Vector3(0, 1, 0);
  assertVector(north.clone().applyQuaternion(eulerToQuaternion(zero)), [1, 0, 0]);
  assertVector(north.clone().applyQuaternion(eulerToQuaternion({ ...zero, heading: 90 })), [0, 1, 0]);
  assertVector(north.clone().applyQuaternion(eulerToQuaternion({ ...zero, heading: -90 })), [0, -1, 0]);
  assertVector(north.clone().applyQuaternion(eulerToQuaternion({ ...zero, pitch: 90 })), [0, 0, -1]);
  assertVector(north.clone().applyQuaternion(eulerToQuaternion({ ...zero, pitch: -90 })), [0, 0, 1]);
  assertVector(right.clone().applyQuaternion(eulerToQuaternion({ ...zero, roll: 90 })), [0, 0, 1]);
  assertVector(right.clone().applyQuaternion(eulerToQuaternion({ ...zero, roll: -90 })), [0, 0, -1]);
});

test("compound attitude round-trip and scene bases", () => {
  const attitude = { heading: 130, pitch: -25, roll: 67 };
  const output = quaternionToEuler(eulerToQuaternion(attitude));
  close(output.heading, attitude.heading);
  close(output.pitch, attitude.pitch);
  close(output.roll, attitude.roll);
  assertVector(new Vector3(1, 0, 0).applyQuaternion(nedToThree), [0, 0, -1]);
  assertVector(new Vector3(0, 1, 0).applyQuaternion(nedToThree), [1, 0, 0]);
  assertVector(new Vector3(0, 0, 1).applyQuaternion(nedToThree), [0, -1, 0]);
  assertVector(new Vector3(1, 0, 0).applyQuaternion(nedToEnu), [0, 1, 0]);
  assertVector(new Vector3(0, 1, 0).applyQuaternion(nedToEnu), [1, 0, 0]);
  assertVector(new Vector3(0, 0, 1).applyQuaternion(nedToEnu), [0, 0, -1]);
});

test("SLERP takes the short path across heading zero", () => {
  const midpoint = interpolateAttitude({ ...zero, heading: 359 }, { ...zero, heading: 1 }, 0.5);
  close(normalizeRoll(quaternionToEuler(midpoint).heading), 0);
  close(midpoint.length(), 1);
  close(quaternionToEuler(interpolateAttitude(zero, { ...zero, pitch: 60 }, 0.5)).pitch, 30);
});

test("deterministic presets and time lookup including at the edges", () => {
  const dataset = makeMockFlight();
  assert.deepEqual(dataset, makeMockFlight());
  assert.notDeepEqual(dataset, makeMockFlight("default", 22));
  assert.equal(dataset.samples.length, 1201);
  assert.equal(dataset.samples.at(-1)?.timestamp, 120_000);
  assert.equal(sampleAt(dataset.samples, -1).sample, dataset.samples[0]);
  assert.equal(sampleAt(dataset.samples, 100).sample, dataset.samples[1]);
  assert.equal(sampleAt(dataset.samples, 200_000).sample, dataset.samples.at(-1));
  const { sample } = sampleAt(dataset.samples, 50);
  assert.equal(sample.timestamp, 50);
  close(sample.speed, (dataset.samples[0].speed + dataset.samples[1].speed) / 2);
  close(interpolatePosition({ longitude: 179, latitude: 0, altitude: 0 }, { longitude: -179, latitude: 1, altitude: 10 }, 0.5).longitude, -180);
});
