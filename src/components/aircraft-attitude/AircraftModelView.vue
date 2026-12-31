<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  AmbientLight, AxesHelper, Color, DirectionalLight, GridHelper, Group, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
  type Object3D, type Quaternion,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildCivilAircraft, disposeSceneObject } from "./aircraftModel";
import { assetToBody, nedToThree } from "./coordinateTransform";
import type { AircraftAttitude, AircraftSimulatorProps } from "./types";

const props = defineProps<{
  attitude: AircraftAttitude;
  quaternion: Quaternion;
  modelUrl?: string;
  modelToBody?: AircraftSimulatorProps["modelToBody"];
  showAxes: boolean;
}>();
const emit = defineEmits<{ error: [message: string] }>();
const host = ref<HTMLDivElement>();
const status = ref("");
const axesVisible = ref(props.showAxes);
const gridVisible = ref(true);
const scene = new Scene();
const body = new Group();
const model = new Group();
const worldAxes = new AxesHelper(2.4);
const bodyAxes = new AxesHelper(2.8);
const grid = new GridHelper(30, 30, 0x466581, 0x223d55);
const camera = new PerspectiveCamera(42, 1, 0.1, 160);
let renderer: WebGLRenderer | undefined;
let controls: OrbitControls | undefined;
let observer: ResizeObserver | undefined;
let installed: Object3D | undefined;
let generation = 0;
let destroyed = false;
let frame: number | undefined;
const views = {
  free: [11, 8, 12], front: [0, 0.4, -16], side: [16, 0.4, 0], top: [0, 16, 0.01],
} as const;

function render() {
  if (!renderer || frame !== undefined) return;
  frame = requestAnimationFrame(() => {
    frame = undefined;
    renderer?.render(scene, camera);
  });
}

function setView(view: keyof typeof views) {
  camera.position.copy(new Vector3(...views[view]));
  controls?.target.set(0, 0, 0);
  controls?.update();
  render();
}

function install(next: Object3D, custom: boolean) {
  if (installed) {
    model.remove(installed);
    disposeSceneObject(installed);
  }
  installed = next;
  model.quaternion.copy(custom ? assetToBody(props.modelToBody) : assetToBody());
  model.add(next);
  render();
}

async function loadModel() {
  if (!renderer) return;
  const version = ++generation;
  if (!props.modelUrl) {
    status.value = "";
    install(buildCivilAircraft(), false);
    return;
  }
  status.value = "正在加载飞机模型…";
  try {
    const gltf = await new GLTFLoader().loadAsync(props.modelUrl);
    if (destroyed || version !== generation) {
      disposeSceneObject(gltf.scene);
      return;
    }
    install(gltf.scene, true);
    status.value = "";
  } catch {
    if (destroyed || version !== generation) return;
    install(buildCivilAircraft(), false);
    status.value = "模型加载失败，已使用内置飞机。";
    emit("error", status.value);
  }
}

function updatePose() {
  body.quaternion.multiplyQuaternions(nedToThree, props.quaternion);
  render();
}
function contextLost(event: Event) {
  event.preventDefault();
  status.value = "三维模型的 WebGL 上下文已丢失。";
  emit("error", status.value);
}
function contextRestored() {
  status.value = "";
  render();
}

watch(() => props.quaternion, updatePose);
watch(() => props.showAxes, value => { axesVisible.value = value; });
watch([axesVisible, gridVisible], () => {
  worldAxes.visible = bodyAxes.visible = axesVisible.value;
  grid.visible = gridVisible.value;
  render();
}, { immediate: true });
watch(() => props.modelUrl, loadModel);
watch(() => props.modelToBody, () => {
  if (props.modelUrl && installed && !status.value) model.quaternion.copy(assetToBody(props.modelToBody));
  render();
});

onMounted(() => {
  const element = host.value!;
  try {
    renderer = new WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.domElement.addEventListener("webglcontextlost", contextLost);
    renderer.domElement.addEventListener("webglcontextrestored", contextRestored);
    element.appendChild(renderer.domElement);
    scene.background = new Color("#0b1b2b");
    scene.add(new AmbientLight("#d4e6ff", 2.5));
    const key = new DirectionalLight("#ffffff", 3);
    key.position.set(5, 9, 4);
    scene.add(key);
    grid.position.y = -1.2;
    worldAxes.position.set(-5, -1.2, 4);
    scene.add(grid, worldAxes, body);
    body.add(model, bodyAxes);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.minDistance = 5;
    controls.maxDistance = 60;
    controls.addEventListener("change", render);
    observer = new ResizeObserver(() => {
      if (!element.clientWidth || !element.clientHeight) return;
      camera.aspect = element.clientWidth / element.clientHeight;
      camera.updateProjectionMatrix();
      renderer?.setSize(element.clientWidth, element.clientHeight, false);
      render();
    });
    observer.observe(element);
    setView("free");
    updatePose();
    void loadModel();
  } catch {
    status.value = "当前浏览器无法启动 Three.js WebGL。";
    emit("error", status.value);
  }
});

onBeforeUnmount(() => {
  destroyed = true;
  if (frame !== undefined) cancelAnimationFrame(frame);
  observer?.disconnect();
  controls?.removeEventListener("change", render);
  controls?.dispose();
  worldAxes.dispose();
  bodyAxes.dispose();
  grid.dispose();
  if (installed) disposeSceneObject(installed);
  renderer?.domElement.removeEventListener("webglcontextlost", contextLost);
  renderer?.domElement.removeEventListener("webglcontextrestored", contextRestored);
  renderer?.dispose();
  renderer?.forceContextLoss();
  renderer?.domElement.remove();
  renderer = undefined;
});
</script>

<template>
  <div class="aircraft-view-tools">
    <button type="button" @click="setView('front')">正视</button>
    <button type="button" @click="setView('side')">侧视</button>
    <button type="button" @click="setView('top')">俯视</button>
    <button type="button" @click="setView('free')">自由 / 复位</button>
    <label><input v-model="axesVisible" type="checkbox"> 坐标轴</label>
    <label><input v-model="gridVisible" type="checkbox"> 网格</label>
  </div>
  <div class="model-surface">
    <div ref="host" class="aircraft-canvas" aria-label="三维飞机姿态"></div>
    <span v-if="axesVisible" class="axes-key"><b>X</b> 前 / <b>Y</b> 右 / <b>Z</b> 下（机体系）</span>
    <p v-if="status" class="aircraft-view-message" role="status">{{ status }}</p>
  </div>
  <p class="aircraft-view-readout">
    俯仰 {{ attitude.pitch.toFixed(1) }}° · 滚转 {{ attitude.roll.toFixed(1) }}° · 航向 {{ attitude.heading.toFixed(1) }}°
  </p>
</template>

<style scoped>
.model-surface { position: relative; }
.axes-key { position: absolute; bottom: 8px; left: 10px; color: #d8e9fa; font-size: 11px; pointer-events: none; }
.axes-key b:nth-child(1) { color: #ff8d8d; }
.axes-key b:nth-child(2) { color: #7efaac; }
.axes-key b:nth-child(3) { color: #9dbfff; }
</style>
