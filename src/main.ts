import { createApp } from "vue";
import App from "./App.vue";
import { refreshSimulationMapView } from "@/services/satelliteSimulationEngine";
import { initSimulationPlayback } from "@/services/simulationPlayback";

/**
 * 前端入口：挂载 Harness 组件预览应用。
 */
refreshSimulationMapView();
initSimulationPlayback();

createApp(App).mount("#app");