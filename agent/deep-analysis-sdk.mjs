/**
 * deep-analysis 联调 SDK 的 ESM 入口（新前端项目用 Vite / React / Vue 时推荐）。
 * 复用同目录 UMD 版本，保证两份入口行为完全一致。
 *
 *   import { createClient, createViewModel } from '<host>/deep-analysis-sdk.mjs';
 *   const client = createClient({ baseUrl: 'http://127.0.0.1:18080' });
 */
import './deep-analysis-sdk.js';

const SDK = globalThis.DeepAnalysisSDK;

if (!SDK) {
  throw new Error('deep-analysis-sdk.js 未加载，无法初始化 ESM 入口');
}

export const VERSION = SDK.VERSION;
export const DeepAnalysisClient = SDK.DeepAnalysisClient;
export const createClient = SDK.createClient;
export const createViewModel = SDK.createViewModel;
export const inferBaseUrl = SDK.inferBaseUrl;
export default SDK;
