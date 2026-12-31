/** Position uses WGS84 degrees and ellipsoid altitude in metres. */
export interface AircraftPosition {
  longitude: number;
  latitude: number;
  altitude: number;
}

/** Intrinsic ZYX in degrees. Body FRD to reference NED. Heading is clockwise from true north,
 * pitch is nose-up, and roll is right-wing-down. */
export interface AircraftAttitude {
  heading: number;
  pitch: number;
  roll: number;
}

export interface AircraftFlightSample {
  timestamp: number; // Milliseconds relative to the start of the dataset.
  position: AircraftPosition;
  attitude: AircraftAttitude;
  speed: number; // Metres per second.
}

export interface AircraftFlightDataset {
  id: string;
  name: string;
  modelId: string;
  samples: AircraftFlightSample[];
}

export type FlightDataMode = "mock" | "manual" | "external";

export interface AircraftDataSource {
  load(): Promise<AircraftFlightDataset>;
  subscribe?(listener: (sample: AircraftFlightSample) => void): () => void;
  dispose?(): void;
}

export interface AircraftSimulatorProps {
  title?: string;
  dataMode?: FlightDataMode;
  dataset?: AircraftFlightDataset;
  currentSample?: AircraftFlightSample;
  dataSource?: AircraftDataSource;
  modelUrl?: string;
  /** Body FRD from the supplied asset's original XYZ axes. */
  modelToBody?: { x: number; y: number; z: number; w: number };
  autoplay?: boolean;
  loop?: boolean;
  playbackRate?: number;
  showControls?: boolean;
  showAxes?: boolean;
  readonly?: boolean;
}
