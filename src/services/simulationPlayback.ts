import { watch } from "vue";
import { simulationState } from "@/data/simulationState";
import { notifyDataSourcesChanged } from "@/data/dataSources";
import { refreshSimulationMapView } from "@/services/satelliteSimulationEngine";

/** requestAnimationFrame 句柄 */
let rafId: number | null = null;

/** 上一帧时间戳（performance.now） */
let lastFrameMs: number | null = null;

/**
 * 停止播放循环并释放 rAF。
 */
export function stopSimulationPlaybackLoop(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  lastFrameMs = null;
}

/**
 * 单帧推进 currentTime。
 *
 * @param now - performance.now()
 */
function onPlaybackFrame(now: number): void {
  if (!simulationState.isPlaying) {
    stopSimulationPlaybackLoop();
    return;
  }

  if (lastFrameMs === null) {
    lastFrameMs = now;
  }

  const deltaMs = (now - lastFrameMs) * simulationState.playbackSpeed;
  lastFrameMs = now;

  let next = simulationState.currentTime + deltaMs;
  if (next >= simulationState.endTime) {
    next = simulationState.endTime;
    simulationState.isPlaying = false;
  }
  simulationState.currentTime = next;
  refreshSimulationMapView();
  notifyDataSourcesChanged();

  if (simulationState.isPlaying) {
    rafId = requestAnimationFrame(onPlaybackFrame);
  } else {
    stopSimulationPlaybackLoop();
  }
}

/**
 * 启动播放循环（若已在播放则忽略）。
 */
function startSimulationPlaybackLoop(): void {
  if (rafId !== null) return;
  lastFrameMs = null;
  rafId = requestAnimationFrame(onPlaybackFrame);
}

/**
 * 注册对 simulationState.isPlaying 的监听；在应用入口调用一次。
 */
export function initSimulationPlayback(): void {
  watch(
    () => simulationState.isPlaying,
    (playing) => {
      if (playing) {
        if (simulationState.currentTime >= simulationState.endTime) {
          simulationState.currentTime = simulationState.startTime;
        }
        startSimulationPlaybackLoop();
      } else {
        stopSimulationPlaybackLoop();
      }
    },
  );
}