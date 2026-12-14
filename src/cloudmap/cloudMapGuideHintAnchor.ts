import type { InjectionKey, Ref } from "vue";

/** provide/inject：实时渲染标题行右侧的步骤说明挂载点。 */
export const cloudMapGuideHintAnchorKey: InjectionKey<Ref<HTMLElement | null>> = Symbol("cloudMapGuideHintAnchor");