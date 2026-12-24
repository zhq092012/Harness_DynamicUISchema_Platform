<script setup lang="ts">
import {
  THEME_PREFERENCE_OPTIONS,
  useTheme,
} from "@/composables/useTheme";
import type { ThemePreference } from "@/theme/themeState";

const { themePreference, setTheme } = useTheme();

/**
 * 切换主题偏好。
 *
 * @param event - 下拉框 change 事件
 */
function onChange(event: Event): void {
  setTheme((event.target as HTMLSelectElement).value as ThemePreference);
}
</script>

<template>
  <!-- 主题切换：仅影响展示层 CSS Token -->
  <label class="theme-pref" for="theme-preference-select">
    <span class="theme-pref__label">主题</span>
    <select
      id="theme-preference-select"
      class="theme-pref__select"
      :value="themePreference"
      @change="onChange"
    >
      <option v-for="opt in THEME_PREFERENCE_OPTIONS" :key="opt.value" :value="opt.value">
        {{ opt.label }}
      </option>
    </select>
  </label>
</template>

<style scoped>
.theme-pref {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.theme-pref__label {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.theme-pref__select {
  box-sizing: border-box;
  height: 32px;
  padding: 0 10px;
  font-size: 12px;
  line-height: 1;
  border-radius: 6px;
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-muted);
  color: var(--color-text-primary);
  cursor: pointer;
}

.theme-pref__select:hover {
  background: var(--color-surface-hover);
}

.theme-pref__select option {
  background: var(--color-surface);
  color: var(--color-text-primary);
}

.theme-pref__select:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}
</style>
