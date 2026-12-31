import { computed, ref, shallowRef } from "vue";
import { eulerToQuaternion, normalizeHeading, sampleAt, upperSampleIndex } from "./attitudeMath";
import { validateDataset, validateSample, validParameter, type FlightParameter } from "./flightDataSource";
import { makeMockFlight, type FlightPreset } from "./mockFlightData";
import type { AircraftFlightDataset, AircraftFlightSample, FlightDataMode } from "./types";
import { useFlightPlayback } from "./useFlightPlayback";

export function useAircraftState() {
  const mode = ref<FlightDataMode>("mock");
  const mock = shallowRef(makeMockFlight());
  const external = shallowRef<AircraftFlightDataset>();
  const liveSample = shallowRef<AircraftFlightSample>();
  const liveRecords = shallowRef<AircraftFlightSample[]>([]);
  const manual = shallowRef<AircraftFlightSample>(mock.value.samples[0]);
  const manualRecords = shallowRef<AircraftFlightSample[]>([]);
  let manualStarted = 0;
  let savedMockTime = 0;
  let savedExternalTime = 0;
  const dataset = computed(() => mode.value === "external" ? external.value : mock.value);
  const duration = computed(() => mode.value === "manual" ? 0 : dataset.value?.samples.at(-1)?.timestamp ?? 0);
  const playback = useFlightPlayback(() => duration.value, () =>
    mode.value !== "manual" && !(mode.value === "external" && liveSample.value),
  );
  const { currentTime } = playback;
  const current = computed(() => {
    if (mode.value === "manual") return { sample: manual.value, quaternion: eulerToQuaternion(manual.value.attitude) };
    if (mode.value === "external" && liveSample.value) {
      return { sample: liveSample.value, quaternion: eulerToQuaternion(liveSample.value.attitude) };
    }
    return sampleAt(dataset.value?.samples ?? [mock.value.samples[0]], currentTime.value);
  });
  const chartSamples = computed(() => {
    if (mode.value === "manual") return manualRecords.value;
    if (mode.value === "external" && liveSample.value) return liveRecords.value;
    return dataset.value?.samples ?? [];
  });

  function setMode(next: FlightDataMode) {
    if (mode.value === next) return;
    const previous = current.value.sample;
    if (mode.value === "mock") savedMockTime = currentTime.value;
    if (mode.value === "external") savedExternalTime = currentTime.value;
    playback.pause();
    mode.value = next;
    if (next === "manual") {
      manualStarted = performance.now() - (manualRecords.value.at(-1)?.timestamp ?? 0);
      recordManual(previous);
    }
    playback.seek(next === "mock" ? savedMockTime : next === "external" ? savedExternalTime : 0);
  }

  function setPreset(preset: FlightPreset) {
    mock.value = makeMockFlight(preset);
    savedMockTime = 0;
    setMode("mock");
    playback.reset();
  }

  function setDataset(value: AircraftFlightDataset) {
    external.value = validateDataset(value);
    clearLive();
    savedExternalTime = 0;
    if (mode.value === "external") playback.reset();
  }

  function setSample(value: AircraftFlightSample) {
    const sample = validateSample(value);
    const previous = liveSample.value;
    if (previous && previous.timestamp === sample.timestamp && previous.speed === sample.speed
      && previous.position.longitude === sample.position.longitude && previous.position.latitude === sample.position.latitude
      && previous.position.altitude === sample.position.altitude && previous.attitude.heading === sample.attitude.heading
      && previous.attitude.pitch === sample.attitude.pitch && previous.attitude.roll === sample.attitude.roll) return;
    if (mode.value === "external") playback.pause();
    const records = liveRecords.value;
    liveRecords.value = [...records.filter(record => record.timestamp < sample.timestamp).slice(-599), sample];
    liveSample.value = sample;
  }

  function clearLive() {
    liveSample.value = undefined;
    liveRecords.value = [];
  }

  function recordManual(value: AircraftFlightSample) {
    const last = manualRecords.value.at(-1);
    const timestamp = last ? Math.max(last.timestamp + 1, Math.round(performance.now() - manualStarted)) : 0;
    manual.value = { ...value, timestamp };
    manualRecords.value = [...manualRecords.value.slice(-599), manual.value];
  }

  function updateParameter(name: FlightParameter, value: number) {
    if (mode.value !== "manual" || !validParameter(name, value)) return false;
    const sample = manual.value;
    if (name === "speed") recordManual({ ...sample, speed: value });
    else if (name === "heading" || name === "pitch" || name === "roll") {
      recordManual({ ...sample, attitude: { ...sample.attitude, [name]: name === "heading" ? normalizeHeading(value) : value } });
    } else {
      recordManual({ ...sample, position: { ...sample.position, [name]: value } });
    }
    return true;
  }

  function clearManual() {
    manualRecords.value = [];
    manualStarted = performance.now();
    manual.value = { ...manual.value, timestamp: 0 };
  }

  function step(direction: -1 | 1) {
    if (!dataset.value || mode.value === "manual" || (mode.value === "external" && liveSample.value)) return;
    playback.pause();
    const { samples } = dataset.value;
    const upper = upperSampleIndex(samples, currentTime.value);
    let index = upper;
    if (direction < 0) index = samples[upper - 1]?.timestamp === currentTime.value ? upper - 2 : upper - 1;
    playback.seek(samples[Math.max(0, Math.min(index, samples.length - 1))].timestamp);
  }

  return {
    mode, current, duration, dataset, chartSamples, liveSample, manualRecords, playback, setMode, setPreset,
    setDataset, setSample, clearLive, updateParameter, clearManual, step,
    restoreManual: () => recordManual(mock.value.samples[0]),
  };
}
