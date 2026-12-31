<script setup lang="ts">
import { computed, useId } from "vue";
import { normalizeHeading } from "./attitudeMath";
import type { AircraftFlightSample } from "./types";

const props = defineProps<{ sample: AircraftFlightSample }>();
const clip = `horizon-${useId()}`;
const pitchMarks = [-60, -50, -40, -30, -20, -10, 10, 20, 30, 40, 50, 60];
const rollMarks = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60];
const headings = computed(() => {
  const heading = props.sample.attitude.heading;
  const first = Math.floor((heading - 45) / 10) * 10;
  return Array.from({ length: 11 }, (_, index) => {
    const angle = first + index * 10;
    const bearing = normalizeHeading(angle);
    const cardinal = ({ 0: "N", 90: "E", 180: "S", 270: "W" } as Record<number, string>)[bearing];
    return { x: 210 + (angle - heading) * 4, label: cardinal ?? String(bearing).padStart(3, "0") };
  });
});
const readouts = computed(() => [
  ["俯仰", `${props.sample.attitude.pitch.toFixed(1)}°`],
  ["滚转", `${props.sample.attitude.roll.toFixed(1)}°`],
  ["航向", `${props.sample.attitude.heading.toFixed(1)}°`],
  ["高度", `${props.sample.position.altitude.toFixed(0)} m`],
  ["速度", `${props.sample.speed.toFixed(1)} m/s`],
]);
</script>

<template>
  <div class="instrument">
    <svg class="instrument-display" viewBox="0 0 420 265" role="img" aria-label="人工地平仪和航向刻度带">
      <defs>
        <clipPath :id="clip"><circle cx="210" cy="116" r="96"/></clipPath>
      </defs>
      <circle cx="210" cy="116" r="101" fill="#102237" stroke="#587489" />
      <g :clip-path="`url(#${clip})`">
        <!-- The world horizon moves opposite the bank and down when the nose pitches up. -->
        <g :transform="`translate(210 116) rotate(${-sample.attitude.roll}) translate(0 ${sample.attitude.pitch * 2.15})`">
          <path d="M-410 -400H410V0H-410Z" fill="#347ba9" />
          <path d="M-410 0H410V400H-410Z" fill="#916240" />
          <path d="M-410 0H410" stroke="#fff" stroke-width="2" />
          <g v-for="mark in pitchMarks" :key="mark" :transform="`translate(0 ${-mark * 2.15})`" fill="#fff">
            <path :d="mark % 20 === 0 ? 'M-31 0H31' : 'M-19 0H19'" stroke="#fff" />
            <text v-if="mark % 20 === 0" x="37" y="4" font-size="10">{{ Math.abs(mark) }}</text>
          </g>
        </g>
      </g>
      <g v-for="mark in rollMarks" :key="mark" :transform="`rotate(${mark} 210 116)`" fill="#e0eeff">
        <path :d="mark % 30 === 0 ? 'M210 16V28' : 'M210 18V24'" stroke="currentColor" />
        <text v-if="mark !== 0 && mark % 30 === 0" x="210" y="39" text-anchor="middle" font-size="9">{{ Math.abs(mark) }}</text>
      </g>
      <path d="M118 116h47l13 9h12 M302 116h-47l-13 9h-12" fill="none" stroke="#172c3e" stroke-width="6" />
      <path d="M118 116h47l13 9h12 M302 116h-47l-13 9h-12" fill="none" stroke="#ffdb78" stroke-width="3" />
      <circle cx="210" cy="116" r="4" fill="#ffdb78" stroke="#172c3e" stroke-width="2" />
      <path :transform="`rotate(${sample.attitude.roll} 210 116)`" d="M210 25l-6 10h12Z" fill="#ffdb78" />
      <svg x="35" y="222" width="350" height="36" viewBox="35 222 350 36">
        <rect x="35" y="222" width="350" height="35" rx="4" fill="#102237" stroke="#587489"/>
        <g v-for="tick in headings" :key="tick.x" :transform="`translate(${tick.x} 0)`">
          <path d="M0 223v7" stroke="#93bad7" />
          <text x="0" y="247" fill="#e0eeff" text-anchor="middle" font-size="11">{{ tick.label }}</text>
        </g>
        <path d="M203 222h14l-7 9Z" fill="#ffdb78"/>
      </svg>
    </svg>
    <dl class="instrument-readouts">
      <div v-for="[name, value] in readouts" :key="name"><dt>{{ name }}</dt><dd>{{ value }}</dd></div>
    </dl>
  </div>
</template>

<style scoped>
.instrument { display: grid; place-items: center; min-height: 306px; background: #0b1b2b; border-radius: 6px; color: #ebf5ff; }
.instrument-display { width: min(100%, 415px); max-height: 244px; }
.instrument-readouts { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 16px; padding: 5px 10px 10px; margin: 0; text-align: center; }
.instrument-readouts dt { color: #a8bfd4; font-size: 12px; }
.instrument-readouts dd { margin: 3px 0 0; font-variant-numeric: tabular-nums; font-weight: 600; }
</style>

