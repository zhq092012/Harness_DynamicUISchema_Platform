/**
 * HTTP 层组件 Manifest：直接引用 shared 目录（与前端校验共用，勿在此手写重复定义）。
 */
import { componentCatalog } from "../shared/manifests/componentCatalog.js";
import type {
  ComponentEventManifest,
  ComponentPropManifest,
  ComponentTypeManifest,
} from "../shared/manifests/types.js";

/** 与历史 HTTP 响应字段名兼容 */
export type ComponentPropSchema = ComponentPropManifest;
export type ComponentEventSchema = ComponentEventManifest;
export type ComponentManifest = ComponentTypeManifest;

/** Agent / GET /api/harness/components/* 使用的同一份 catalog */
export const componentManifestByType: Record<string, ComponentTypeManifest> =
  componentCatalog;