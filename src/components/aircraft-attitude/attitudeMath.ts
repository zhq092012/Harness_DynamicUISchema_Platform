import { Euler, Quaternion } from "three";
import type { AircraftAttitude, AircraftFlightSample, AircraftPosition } from "./types";

export const degreesToRadians = (degrees: number) => degrees * Math.PI / 180;
export const radiansToDegrees = (radians: number) => radians * 180 / Math.PI;
export const normalizeHeading = (heading: number) => ((heading % 360) + 360) % 360;
export const normalizeRoll = (roll: number) => normalizeHeading(roll + 180) - 180;
const lerp = (start: number, end: number, fraction: number) => start + (end - start) * fraction;

/** Active rotation: Rz(heading) Ry(pitch) Rx(roll), mapping a body FRD vector into NED. */
export function eulerToQuaternion({ roll, pitch, heading }: AircraftAttitude): Quaternion {
  return new Quaternion().setFromEuler(new Euler(
    degreesToRadians(roll), degreesToRadians(pitch), degreesToRadians(heading), "ZYX",
  ));
}

export function quaternionToEuler(quaternion: Quaternion): AircraftAttitude {
  const angles = new Euler().setFromQuaternion(quaternion, "ZYX");
  return {
    roll: normalizeRoll(radiansToDegrees(angles.x)),
    pitch: radiansToDegrees(angles.y),
    heading: normalizeHeading(radiansToDegrees(angles.z)),
  };
}

export function interpolateAttitude(start: AircraftAttitude, end: AircraftAttitude, fraction: number): Quaternion {
  return eulerToQuaternion(start).slerp(eulerToQuaternion(end), fraction);
}

export function interpolatePosition(start: AircraftPosition, end: AircraftPosition, fraction: number): AircraftPosition {
  return {
    longitude: normalizeRoll(start.longitude + normalizeRoll(end.longitude - start.longitude) * fraction),
    latitude: lerp(start.latitude, end.latitude, fraction),
    altitude: lerp(start.altitude, end.altitude, fraction),
  };
}

/** Upper-bound search. Also gives the prefix of original samples already flown. */
export function upperSampleIndex(samples: readonly AircraftFlightSample[], timestamp: number): number {
  let left = 0;
  let right = samples.length;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (samples[middle].timestamp <= timestamp) left = middle + 1;
    else right = middle;
  }
  return left;
}

export function sampleAt(samples: readonly AircraftFlightSample[], time: number) {
  const upper = upperSampleIndex(samples, time);
  const start = samples[Math.max(0, upper - 1)];
  if (upper === 0 || upper === samples.length || start.timestamp === time) {
    return { sample: start, quaternion: eulerToQuaternion(start.attitude) };
  }
  const end = samples[upper];
  const fraction = (time - start.timestamp) / (end.timestamp - start.timestamp);
  const quaternion = interpolateAttitude(start.attitude, end.attitude, fraction);
  return {
    quaternion,
    sample: {
      timestamp: time,
      position: interpolatePosition(start.position, end.position, fraction),
      attitude: quaternionToEuler(quaternion),
      speed: lerp(start.speed, end.speed, fraction),
    },
  };
}
