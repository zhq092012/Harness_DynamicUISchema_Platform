import { normalizeHeading } from "./attitudeMath";
import type { AircraftDataSource, AircraftFlightDataset, AircraftFlightSample } from "./types";

export const parameterLimits = {
  pitch: [-90, 90], roll: [-180, 180], heading: [0, 360],
  longitude: [-180, 180], latitude: [-90, 90], altitude: [-500, 20000], speed: [0, 400],
} as const;
export type FlightParameter = keyof typeof parameterLimits;

export function validParameter(name: FlightParameter, value: number): boolean {
  const [min, max] = parameterLimits[name];
  return Number.isFinite(value) && value >= min && value <= max;
}

export function validateSample(value: AircraftFlightSample): AircraftFlightSample {
  if (!value || !Number.isFinite(value.timestamp) || value.timestamp < 0 ||
    !value.attitude || !value.position ||
    !validParameter("heading", value.attitude.heading) || !validParameter("pitch", value.attitude.pitch) ||
    !validParameter("roll", value.attitude.roll) || !validParameter("longitude", value.position.longitude) ||
    !validParameter("latitude", value.position.latitude) || !Number.isFinite(value.position.altitude) ||
    !Number.isFinite(value.speed) || value.speed < 0) {
    throw new Error("飞行采样含无效时间、位置、姿态或速度");
  }
  return {
    timestamp: value.timestamp,
    attitude: { ...value.attitude, heading: normalizeHeading(value.attitude.heading) },
    position: { ...value.position },
    speed: value.speed,
  };
}

export function validateDataset(dataset: AircraftFlightDataset): AircraftFlightDataset {
  if (!dataset || !dataset.id || !dataset.name || !dataset.modelId || !Array.isArray(dataset.samples) || !dataset.samples.length) {
    throw new Error("飞行数据集缺少标识、名称、模型或采样");
  }
  const samples = dataset.samples.map(validateSample);
  if (samples[0].timestamp !== 0 || samples.some((sample, index) => index > 0 && sample.timestamp <= samples[index - 1].timestamp)) {
    throw new Error("飞行数据集须从 0 毫秒开始，且采样时间严格递增");
  }
  return { ...dataset, samples };
}

export function connectFlightDataSource(
  source: AircraftDataSource,
  onDataset: (dataset: AircraftFlightDataset) => void,
  onSample: (sample: AircraftFlightSample) => void,
  onError: (error: unknown) => void,
): () => void {
  let active = true;
  let unsubscribe: (() => void) | undefined;
  void Promise.resolve().then(() => active ? source.load() : undefined).then(dataset => {
    if (!active || !dataset) return;
    onDataset(validateDataset(dataset));
    if (!active) return;
    const stop = source.subscribe?.(sample => {
      if (!active) return;
      try { onSample(validateSample(sample)); } catch (error) { onError(error); }
    });
    if (active) unsubscribe = stop;
    else stop?.();
  }).catch(error => { if (active) onError(error); });
  return () => {
    if (!active) return;
    active = false;
    try { unsubscribe?.(); } finally { source.dispose?.(); }
  };
}
