import { normalizeHeading } from "./attitudeMath";
import type { AircraftFlightDataset, AircraftFlightSample } from "./types";

export const flightPresets = {
  default: "默认航线",
  level: "水平姿态",
  pitch: "俯仰变化",
  roll: "滚转变化",
  heading: "航向变化",
  combined: "综合姿态",
} as const;
export type FlightPreset = keyof typeof flightPresets;

export function makeMockFlight(preset: FlightPreset = "default", seed = 21): AircraftFlightDataset {
  const phase = (seed % 360) * Math.PI / 180;
  const combined = preset === "default" || preset === "combined";
  const samples: AircraftFlightSample[] = Array.from({ length: 1201 }, (_, index) => {
    const t = index / 10;
    return {
      timestamp: index * 100,
      position: {
        longitude: -122.65 + 0.24 * (1 - Math.cos(t / 48)),
        latitude: 37.23 + t * 0.0019,
        altitude: 4100 + 450 * Math.sin(t / 39),
      },
      speed: 179 + 17 * Math.sin(t / 22),
      attitude: {
        pitch: combined || preset === "pitch" ? 12 * Math.sin(t / 12 + phase) : 0,
        roll: combined || preset === "roll" ? 28 * Math.sin(t / 15 + phase) : 0,
        heading: combined || preset === "heading" ? normalizeHeading(345 + t * 0.8 + 10 * Math.sin(t / 25)) : 0,
      },
    };
  });
  return { id: `aircraft-${preset}-${seed}`, name: flightPresets[preset], modelId: "civil-demo", samples };
}

export function makeLocalExternalFlight(): AircraftFlightDataset {
  const base = makeMockFlight("combined", 67);
  return {
    ...base, id: "external-fixture", name: "本地遥测示例",
    samples: base.samples.filter((_, index) => index % 5 === 0).map(sample => ({
      ...sample,
      position: { ...sample.position, longitude: 139.38 + (sample.position.longitude + 122.65), latitude: sample.position.latitude - 1.77 },
    })),
  };
}
