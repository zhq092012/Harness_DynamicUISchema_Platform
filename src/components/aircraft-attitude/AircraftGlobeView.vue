<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  Axis, BoundingSphere, Cartesian3, Color, HeadingPitchRange, ImageryLayer, Matrix3, Matrix4, Model,
  PointPrimitiveCollection, PolylineCollection, Quaternion as CesiumQuaternion,
  Transforms, UrlTemplateImageryProvider, Viewer, GridImageryProvider,
  buildModuleUrl, type PointPrimitive, type Polyline,
} from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { Quaternion } from "three";
import { buildCivilAircraft, disposeSceneObject } from "./aircraftModel";
import { assetToBody, nedToEnu } from "./coordinateTransform";
import { upperSampleIndex } from "./attitudeMath";
import type { AircraftFlightSample, AircraftSimulatorProps } from "./types";

const props = defineProps<{
  sample: AircraftFlightSample;
  quaternion: Quaternion;
  samples: AircraftFlightSample[];
  modelUrl?: string;
  modelToBody?: AircraftSimulatorProps["modelToBody"];
}>();
const emit = defineEmits<{ error: [message: string] }>();
const host = ref<HTMLDivElement>();
const follow = ref(false);
const trackVisible = ref(true);
const tilesVisible = ref(false);
const status = ref("");
const modelStatus = ref("");
const tileStatus = ref("");
let viewer: Viewer | undefined;
let observer: ResizeObserver | undefined;
let marker: PointPrimitive | undefined;
let planned: Polyline | undefined;
let flown: Polyline | undefined;
let flownTip: Polyline | undefined;
let aircraft: Model | undefined;
let aircraftUsesCustomModel = false;
let offline: ImageryLayer | undefined;
let fallbackUrl: Promise<string> | undefined;
let generatedUrl: string | undefined;
let currentModelVersion = 0;
let destroyed = false;
let removeRenderError: (() => void) | undefined;
let trackPoints: Cartesian3[] = [];
let lastTrailIndex = -1;
const position = new Cartesian3();
const frameEnu = new Matrix4();
const rotation = new Matrix3();
const pose = new Matrix4();
const worldPose = new Matrix4();
const bodyEnu = new Quaternion();
const cesiumRotation = new CesiumQuaternion();

function point(sample: AircraftFlightSample, result?: Cartesian3) {
  return Cartesian3.fromDegrees(sample.position.longitude, sample.position.latitude, sample.position.altitude, undefined, result);
}

function updatePose() {
  if (!viewer) return;
  point(props.sample, position);
  if (marker) marker.position = position;
  if (aircraft) {
    // Model XYZ -> FRD -> NED -> ENU -> ECEF at this WGS84 position.
    bodyEnu.multiplyQuaternions(nedToEnu, props.quaternion);
    if (aircraftUsesCustomModel) bodyEnu.multiply(assetToBody(props.modelToBody));
    cesiumRotation.x = bodyEnu.x;
    cesiumRotation.y = bodyEnu.y;
    cesiumRotation.z = bodyEnu.z;
    cesiumRotation.w = bodyEnu.w;
    Matrix3.fromQuaternion(cesiumRotation, rotation);
    Matrix4.fromRotationTranslation(rotation, Cartesian3.ZERO, pose);
    Transforms.eastNorthUpToFixedFrame(position, undefined, frameEnu);
    Matrix4.multiplyTransformation(frameEnu, pose, worldPose);
    aircraft.modelMatrix = worldPose;
  }
  updateTrail();
  if (follow.value) {
    Transforms.eastNorthUpToFixedFrame(position, undefined, frameEnu);
    viewer.camera.lookAtTransform(frameEnu, Cartesian3.clone(viewer.camera.position));
  }
  viewer.scene.requestRender();
}

function updateTrail() {
  if (!flown || !flownTip) return;
  const index = upperSampleIndex(props.samples, props.sample.timestamp);
  if (index !== lastTrailIndex) {
    flown.positions = trackPoints.slice(0, index);
    lastTrailIndex = index;
  }
  flownTip.positions = index ? [trackPoints[index - 1], Cartesian3.clone(position)] : [];
}

function updateTrack() {
  trackPoints = props.samples.map(sample => point(sample));
  lastTrailIndex = -1;
  if (planned) planned.positions = trackPoints;
  updatePose();
}

function locate() {
  if (!viewer) return;
  viewer.camera.lookAt(position, new HeadingPitchRange(0, -0.72, 38000));
  if (!follow.value) viewer.camera.lookAtTransform(Matrix4.IDENTITY);
  viewer.scene.requestRender();
}

function getFallbackModelUrl() {
  fallbackUrl ??= (async () => {
    const mesh = buildCivilAircraft();
    try {
      const data = await new GLTFExporter().parseAsync(mesh, { binary: true });
      if (!(data instanceof ArrayBuffer) || destroyed) throw new Error("无法生成内置模型");
      generatedUrl = URL.createObjectURL(new Blob([data], { type: "model/gltf-binary" }));
      return generatedUrl;
    } finally {
      disposeSceneObject(mesh);
    }
  })();
  return fallbackUrl;
}

async function loadAircraft() {
  const currentViewer = viewer;
  if (!currentViewer) return;
  const version = ++currentModelVersion;
  const custom = props.modelUrl;
  modelStatus.value = "正在加载地球场景的飞机模型…";
  async function load(target: Viewer, useCustom: boolean) {
    const url = useCustom && custom ? custom : await getFallbackModelUrl();
    if (destroyed || version !== currentModelVersion) return;
    const next = await Model.fromGltfAsync({
      url, upAxis: Axis.Z, forwardAxis: Axis.X, minimumPixelSize: 42, maximumScale: 850,
      silhouetteColor: Color.fromCssColorString("#9bc8eb"), silhouetteSize: 1,
      incrementallyLoadTextures: false,
    });
    if (destroyed || version !== currentModelVersion || target.isDestroyed()) {
      next.destroy();
      return;
    }
    if (aircraft) target.scene.primitives.remove(aircraft);
    aircraft = target.scene.primitives.add(next);
    aircraftUsesCustomModel = useCustom;
    modelStatus.value = useCustom || !custom ? "" : "地球场景已切换到内置飞机模型。";
    updatePose();
  }
  try {
    await load(currentViewer, Boolean(custom));
  } catch {
    if (destroyed || version !== currentModelVersion) return;
    if (custom) {
      try {
        await load(currentViewer, false);
        if (version === currentModelVersion && !destroyed) emit("error", modelStatus.value);
        return;
      } catch {
        if (destroyed || version !== currentModelVersion) return;
      }
    }
    modelStatus.value = "飞机模型不可用，位置标记和轨迹仍可查看。";
    emit("error", modelStatus.value);
  }
}

watch([() => props.samples, () => props.sample, () => props.quaternion, () => props.modelToBody],
  ([samples], [previousSamples]) => {
    if (samples !== previousSamples) updateTrack();
    else updatePose();
  },
);
watch(() => props.modelUrl, loadAircraft);
watch(follow, enabled => {
  if (enabled) locate();
  else {
    viewer?.camera.lookAtTransform(Matrix4.IDENTITY);
    viewer?.scene.requestRender();
  }
});
watch(trackVisible, visible => {
  if (planned) planned.show = visible;
  if (flown) flown.show = visible;
  if (flownTip) flownTip.show = visible;
  viewer?.scene.requestRender();
});
watch(tilesVisible, visible => {
  if (!viewer) return;
  if (!visible) {
    if (offline) viewer.imageryLayers.remove(offline);
    offline = undefined;
    tileStatus.value = "";
  } else {
    const imagery = new UrlTemplateImageryProvider({
      url: "/offline_tiles/{z}/{x}/{y}.jpg", maximumLevel: 8,
    });
    // Server only serves z4–8. Start with the global grid and reveal tiles when zoomed in.
    const emptyTile = document.createElement("canvas");
    emptyTile.width = emptyTile.height = 1;
    const requestImage = imagery.requestImage.bind(imagery);
    imagery.requestImage = (x, y, level, request) => level < 4
      ? Promise.resolve(emptyTile) : requestImage(x, y, level, request);
    imagery.errorEvent.addEventListener(error => {
      if (!tilesVisible.value || error.level < 4) return;
      tileStatus.value = "离线瓦片部分不可用，仍可使用参考网格。";
    });
    offline = viewer.imageryLayers.addImageryProvider(imagery);
  }
  viewer.scene.requestRender();
});

onMounted(() => {
  try {
    // Provide Cesium's application-local resource root in development and in the production build.
    const base = import.meta.env.DEV ? "/node_modules/cesium/Build/Cesium/" : `${import.meta.env.BASE_URL}aircraft-cesium/`;
    (globalThis as typeof globalThis & { CESIUM_BASE_URL?: string }).CESIUM_BASE_URL = base;
    buildModuleUrl("");
    viewer = new Viewer(host.value!, {
      baseLayer: new ImageryLayer(new GridImageryProvider({
        color: Color.fromCssColorString("#385d7b"),
        glowColor: Color.fromCssColorString("#233b51"),
        backgroundColor: Color.fromCssColorString("#142d42"),
      })),
      baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
      navigationHelpButton: false, timeline: false, animation: false, fullscreenButton: false,
      selectionIndicator: false, infoBox: false, requestRenderMode: true,
      maximumRenderTimeChange: Infinity, shouldAnimate: false, skyBox: false, skyAtmosphere: false,
    });
    viewer.resolutionScale = Math.min(1, 1.75 / (window.devicePixelRatio || 1));
    viewer.scene.globe.enableLighting = false;
    viewer.scene.backgroundColor = Color.fromCssColorString("#081321");
    viewer.scene.screenSpaceCameraController.minimumZoomDistance = 60;
    const points = viewer.scene.primitives.add(new PointPrimitiveCollection());
    marker = points.add({
      position, pixelSize: 8, color: Color.fromCssColorString("#f7cb6c"),
      outlineColor: Color.BLACK, outlineWidth: 1, disableDepthTestDistance: 0,
    });
    const lines = viewer.scene.primitives.add(new PolylineCollection());
    planned = lines.add({ positions: [], width: 2 });
    planned.material.uniforms.color = Color.fromCssColorString("#7894ad");
    flown = lines.add({ positions: [], width: 3 });
    flown.material.uniforms.color = Color.fromCssColorString("#53dede");
    flownTip = lines.add({ positions: [], width: 3 });
    flownTip.material.uniforms.color = Color.fromCssColorString("#53dede");
    removeRenderError = viewer.scene.renderError.addEventListener(() => {
      status.value = "地球视图渲染失败，姿态和时序功能仍可使用。";
      emit("error", status.value);
    });
    observer = new ResizeObserver(() => { viewer?.resize(); viewer?.scene.requestRender(); });
    observer.observe(host.value!);
    updateTrack();
    if (trackPoints.length > 1) {
      viewer.camera.viewBoundingSphere(BoundingSphere.fromPoints(trackPoints), new HeadingPitchRange(0, -0.8, 0));
      viewer.camera.lookAtTransform(Matrix4.IDENTITY);
    } else locate();
    void loadAircraft();
  } catch {
    status.value = "当前浏览器无法启动 Cesium WebGL。";
    emit("error", status.value);
  }
});

onBeforeUnmount(() => {
  destroyed = true;
  observer?.disconnect();
  removeRenderError?.();
  viewer?.destroy();
  viewer = undefined;
  if (generatedUrl) URL.revokeObjectURL(generatedUrl);
});
</script>

<template>
  <div class="aircraft-view-tools">
    <button type="button" @click="locate">定位飞机</button>
    <label><input v-model="follow" type="checkbox"> 跟随飞机</label>
    <label><input v-model="trackVisible" type="checkbox"> 轨迹</label>
    <label><input v-model="tilesVisible" type="checkbox"> 离线瓦片</label>
  </div>
  <div class="globe-surface">
    <div ref="host" class="aircraft-canvas" aria-label="地理空间飞行展示"></div>
    <p v-if="status || modelStatus || tileStatus" class="aircraft-view-message" role="status">{{ status || modelStatus || tileStatus }}</p>
  </div>
  <p class="aircraft-view-readout">
    {{ sample.position.latitude.toFixed(4) }}° 纬度 · {{ sample.position.longitude.toFixed(4) }}° 经度 · {{ sample.position.altitude.toFixed(0) }} m
    <span v-if="trackVisible" class="trail-key">灰蓝：计划 · 青色：已飞</span>
  </p>
</template>

<style scoped>
.globe-surface { position: relative; }
.trail-key { margin-inline-start: 8px; }
</style>

