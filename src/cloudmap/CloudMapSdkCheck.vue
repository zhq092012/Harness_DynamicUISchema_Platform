<script setup lang="ts">
import { ref } from "vue";
import { z } from "zod";
import "../../agent/deep-analysis-sdk.js";

const bootstrapSchema = z.object({
  service: z.string(),
  health: z.object({
    status: z.string(),
    model: z.string().nullable().optional(),
    llm_connected: z.object({ ok: z.boolean() }).nullable().optional(),
  }),
  contract: z.object({ total_steps: z.number().int(), total_calls: z.number().int() }),
  steps: z.array(z.object({ step_id: z.string() })),
});

type Bootstrap = z.infer<typeof bootstrapSchema>;
type Sdk = { createClient(options: { baseUrl: string; fetch: typeof fetch }): { bootstrap(): Promise<unknown> } };

const result = ref<Bootstrap>();
const busy = ref(false);
const error = ref("");

async function check() {
  if (busy.value) return;
  busy.value = true;
  result.value = undefined;
  error.value = "";
  try {
    const { DeepAnalysisSDK } = window as Window & { DeepAnalysisSDK?: Sdk };
    if (!DeepAnalysisSDK?.createClient) throw new Error("交付包 SDK 加载失败。");
    const signal = AbortSignal.timeout(7_000);
    const client = DeepAnalysisSDK.createClient({
      baseUrl: window.location.origin,
      fetch: (input, init) => window.fetch(input, { ...init, signal }),
    });
    const response = bootstrapSchema.safeParse(await client.bootstrap());
    if (!response.success) throw new Error("握手响应不符合交付契约。请确认 Vite 已加载 .env 中的代理目标。");
    result.value = response.data;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "SDK 握手失败。";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section aria-label="Deep Analysis SDK 自检">
    <h3>Deep Analysis SDK 自检</h3>
    <p>通过 Vite 同源代理读取服务状态、模型状态和步骤契约。</p>
    <button type="button" class="demo-primary" :disabled="busy" @click="check">{{ busy ? '正在握手…' : '连接自检' }}</button>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="result">
      <p role="status">SDK 握手成功</p>
      <dl>
        <dt>服务</dt><dd>{{ result.service }} · {{ result.health.status }}</dd>
        <dt>模型</dt><dd>{{ result.health.model || '未返回' }}</dd>
        <dt>模型连通</dt><dd>{{ result.health.llm_connected?.ok === true ? '可用' : result.health.llm_connected?.ok === false ? '不可用' : '未返回' }}</dd>
        <dt>阶段</dt><dd>{{ result.steps.length }} / {{ result.contract.total_steps }}</dd>
        <dt>契约调用数</dt><dd>{{ result.contract.total_calls }}</dd>
      </dl>
    </template>
  </section>
</template>
