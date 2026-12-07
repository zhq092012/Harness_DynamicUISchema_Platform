import { createApp } from "vue";
import App from "./App.vue";
import { bootstrapTheme } from "@/composables/useTheme";
import { refreshSimulationMapView } from "@/services/satelliteSimulationEngine";
import { initSimulationPlayback } from "@/services/simulationPlayback";
import "./styles/theme.css";

/**
 * 前端入口：挂载 Harness 组件预览应用。
 */
bootstrapTheme();
refreshSimulationMapView();
initSimulationPlayback();

createApp(App).mount("#app");