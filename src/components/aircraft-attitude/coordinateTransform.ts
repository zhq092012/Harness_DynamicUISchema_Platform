import { Matrix4, Quaternion, Vector3 } from "three";

/** NED -> Three world: north maps to -Z, east to +X, down to -Y. */
export const nedToThree = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
  new Vector3(0, 0, -1), new Vector3(1, 0, 0), new Vector3(0, -1, 0),
));

/** NED -> ENU: swap north/east and reverse down. Cesium applies ENU -> ECEF at the position. */
export const nedToEnu = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(
  new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(0, 0, -1),
));

export function assetToBody(correction?: { x: number; y: number; z: number; w: number }): Quaternion {
  if (!correction || !Object.values(correction).every(Number.isFinite)) return new Quaternion();
  return new Quaternion(correction.x, correction.y, correction.z, correction.w).normalize();
}
