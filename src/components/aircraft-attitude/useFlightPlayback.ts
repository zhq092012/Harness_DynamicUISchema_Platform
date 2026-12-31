import { ref } from "vue";

export const playbackRates = [0.25, 0.5, 1, 2, 4] as const;
interface FrameScheduler {
  now(): number;
  request(callback: FrameRequestCallback): number;
  cancel(id: number): void;
}

const browserFrames: FrameScheduler = {
  now: () => performance.now(),
  request: callback => requestAnimationFrame(callback),
  cancel: id => cancelAnimationFrame(id),
};

export function useFlightPlayback(duration: () => number, canPlay: () => boolean, frames = browserFrames) {
  const currentTime = ref(0);
  const isPlaying = ref(false);
  const playbackRate = ref(1);
  const loop = ref(false);
  let frame: number | undefined;
  let previous = 0;

  function seek(time: number) {
    if (Number.isFinite(time)) currentTime.value = Math.min(duration(), Math.max(0, time));
  }

  function pause() {
    if (frame !== undefined) frames.cancel(frame);
    frame = undefined;
    isPlaying.value = false;
  }

  function tick(now: number) {
    frame = undefined;
    if (!isPlaying.value || !canPlay() || duration() <= 0) {
      pause();
      return;
    }
    const time = currentTime.value + Math.max(0, now - previous) * playbackRate.value;
    previous = now;
    if (time >= duration() && !loop.value) {
      seek(duration());
      pause();
      return;
    }
    seek(loop.value ? time % duration() : time);
    if (isPlaying.value) frame = frames.request(tick);
  }

  function play() {
    if (isPlaying.value || !canPlay() || duration() <= 0) return;
    if (currentTime.value >= duration()) seek(0);
    previous = frames.now();
    isPlaying.value = true;
    frame = frames.request(tick);
  }

  function reset() {
    pause();
    seek(0);
  }

  function setPlaybackRate(rate: number) {
    if (playbackRates.some(value => value === rate)) playbackRate.value = rate;
  }
  return { currentTime, isPlaying, playbackRate, loop, seek, pause, play, reset, setPlaybackRate };
}
