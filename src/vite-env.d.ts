/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** mock | http；http 时走 Harness Agent */
  readonly VITE_HARNESS_AGENT_MODE?: string;
  /** 可选；默认 /api/harness/agent/chat（经 Vite 代理到 3001） */
  readonly VITE_HARNESS_AGENT_ENDPOINT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<object, object, unknown>;
  export default component;
}