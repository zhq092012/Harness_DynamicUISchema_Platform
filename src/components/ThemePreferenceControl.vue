<script setup lang="ts">
import { computed } from "vue";
import {
  THEME_PREFERENCE_OPTIONS,
  useTheme,
} from "@/composables/useTheme";
import type { ThemePreference } from "@/theme/themeState";

const { themePreference, resolvedTheme, setTheme } = useTheme();
const activeLabel = computed(() =>
  THEME_PREFERENCE_OPTIONS.find((opt) => opt.value === resolvedTheme.value)?.label,
);

/**
 * 切换主题偏好。
 *
 * @param value - 目标偏好
 */
function onSelect(value: ThemePreference): void {
  setTheme(value);
}
</script>

<template>
  <!-- 主题切换：仅影响展示层 CSS Token -->
  <div class="theme-pref" role="group" aria-label="界面主题">
    <span class="theme-pref__label">主题</span>
    <div class="theme-pref__buttons">
      <button
        v-for="opt in THEME_PREFERENCE_OPTIONS"
        :key="opt.value"
        type="button"
        class="theme-pref__btn"
        :class="{ 'theme-pref__btn--active': themePreference === opt.value }"
        :aria-pressed="themePreference === opt.value"
        :title="`当前生效：${activeLabel}`"
        @click="onSelect(opt.value)"
      >
        {{ opt.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.theme-pref {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.theme-pref__label {
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.theme-pref__buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.theme-pref__btn {
  padding: 4px 10px;
  font-size: 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-muted);
  color: var(--color-text-secondary);
  cursor: pointer;
}

.theme-pref__btn:hover {
  background: var(--color-surface-hover);
}

.theme-pref__btn--active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-inverse);
}

.theme-pref__btn:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}
</style>
