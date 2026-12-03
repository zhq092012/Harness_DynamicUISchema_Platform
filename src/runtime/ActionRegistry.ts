import { z } from "zod";
import { uiState } from "@/data/mockData";
import { simulationState } from "@/data/simulationState";
import {
  refreshSimulationMapView,
  seekSimulationTime,
} from "@/services/satelliteSimulationEngine";
import { notifyDataSourcesChanged } from "@/data/dataSources";

/**
 * Action 定义：Zod 参数校验 + 执行函数（execute 入参由 EventEngine safeParse 后传入）。
 */
export interface ActionDefinition {
  schema: z.ZodType;
  execute: (params: unknown) => void;
}

/** setSatelliteTypeFilter 参数 */
const setSatelliteTypeFilterParams = z.object({
  type: z.string().min(1, "type 不能为空"),
});

/** selectSatellite 参数 */
const selectSatelliteParams = z.object({
  id: z.string().min(1, "id 不能为空"),
});

/** clearSatelliteFilter 无参数 */
const clearSatelliteFilterParams = z.object({});

/** selectRegion 参数 */
const selectRegionParams = z.object({
  id: z.string().min(1, "id 不能为空"),
});

/** selectGraphNode 参数 */
const selectGraphNodeParams = z.object({
  id: z.string().min(1, "id 不能为空"),
});

const clearGraphNodeSelectionParams = z.object({});

const clearRegionSelectionParams = z.object({});

/** setSimulationTime 参数 */
const setSimulationTimeParams = z.object({
  time: z.number().finite(),
});

/** setPlaybackSpeed 参数 */
const setPlaybackSpeedParams = z.object({
  speed: z.number().positive().max(16),
});

const playSimulationParams = z.object({});
const pauseSimulationParams = z.object({});
const resetSimulationParams = z.object({});

type SetSatelliteTypeFilterParams = z.infer<typeof setSatelliteTypeFilterParams>;
type SelectSatelliteParams = z.infer<typeof selectSatelliteParams>;
type SelectRegionParams = z.infer<typeof selectRegionParams>;
type SetSimulationTimeParams = z.infer<typeof setSimulationTimeParams>;
type SetPlaybackSpeedParams = z.infer<typeof setPlaybackSpeedParams>;

/**
 * 已注册的 Action 表；未出现在此表中的 action 名称一律拒绝执行。
 */
export const actionRegistry: Record<string, ActionDefinition> = {
  setSatelliteTypeFilter: {
    schema: setSatelliteTypeFilterParams,
    execute(params: unknown) {
      const { type } = params as SetSatelliteTypeFilterParams;
      uiState.selectedType = type;
    },
  },
  selectSatellite: {
    schema: selectSatelliteParams,
    execute(params: unknown) {
      const { id } = params as SelectSatelliteParams;
      uiState.selectedSatelliteId = id;
    },
  },
  clearSatelliteFilter: {
    schema: clearSatelliteFilterParams,
    execute(_params: unknown) {
      uiState.selectedType = null;
      uiState.selectedSatelliteId = null;
    },
  },
  clearSatelliteSelection: {
    schema: clearSatelliteFilterParams,
    execute(_params: unknown) {
      uiState.selectedSatelliteId = null;
    },
  },
  selectRegion: {
    schema: selectRegionParams,
    execute(params: unknown) {
      const { id } = params as SelectRegionParams;
      uiState.selectedRegionId = id;
    },
  },
  clearRegionSelection: {
    schema: clearRegionSelectionParams,
    execute(_params: unknown) {
      uiState.selectedRegionId = null;
    },
  },
  selectGraphNode: {
    schema: selectGraphNodeParams,
    execute(params: unknown) {
      const { id } = params as z.infer<typeof selectGraphNodeParams>;
      uiState.selectedGraphNodeId = id;
    },
  },
  clearGraphNodeSelection: {
    schema: clearGraphNodeSelectionParams,
    execute(_params: unknown) {
      uiState.selectedGraphNodeId = null;
    },
  },
  playSimulation: {
    schema: playSimulationParams,
    execute(_params: unknown) {
      if (simulationState.currentTime >= simulationState.endTime) {
        simulationState.currentTime = simulationState.startTime;
        refreshSimulationMapView();
      }
      simulationState.isPlaying = true;
    },
  },
  pauseSimulation: {
    schema: pauseSimulationParams,
    execute(_params: unknown) {
      simulationState.isPlaying = false;
    },
  },
  setSimulationTime: {
    schema: setSimulationTimeParams,
    execute(params: unknown) {
      const { time } = params as SetSimulationTimeParams;
      simulationState.isPlaying = false;
      seekSimulationTime(time);
    },
  },
  setPlaybackSpeed: {
    schema: setPlaybackSpeedParams,
    execute(params: unknown) {
      const { speed } = params as SetPlaybackSpeedParams;
      simulationState.playbackSpeed = speed;
      notifyDataSourcesChanged();
    },
  },
  resetSimulation: {
    schema: resetSimulationParams,
    execute(_params: unknown) {
      simulationState.isPlaying = false;
      simulationState.currentTime = simulationState.startTime;
      refreshSimulationMapView();
      notifyDataSourcesChanged();
    },
  },
};

/**
 * 按名称查找 Action。
 *
 * @param actionName - Schema events 中的 action 字段
 */
export function resolveAction(actionName: string): ActionDefinition | undefined {
  return actionRegistry[actionName];
}