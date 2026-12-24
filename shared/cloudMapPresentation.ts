import { z } from "zod";

const id = z.string().min(1).max(160);
const label = z.string().max(300);
const base = { id, title: label.optional() };
const scalar = z.union([z.string().max(4000), z.number(), z.boolean(), z.null()]);
const unique = (ids: string[]) => new Set(ids).size === ids.length;

const block = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("markdown"), data: z.object({ text: z.string().max(50_000) }) }),
  z.object({
    ...base, type: z.literal("table"),
    data: z.object({
      columns: z.array(z.object({ key: id, label })).min(1).max(30),
      rows: z.array(z.record(id, scalar).and(z.object({ id }))).max(500),
    }).refine(({ rows, columns }) => unique(rows.map(row => row.id)) && unique(columns.map(column => column.key))),
  }),
  z.object({
    ...base, type: z.literal("chart"),
    data: z.object({
      kind: z.enum(["bar", "line"]),
      categories: z.array(label).max(300),
      series: z.array(z.object({ name: label, values: z.array(z.number()).max(300) })).min(1).max(8),
    }).refine(({ categories, series }) => series.every(item => item.values.length === categories.length)),
  }),
  z.object({
    ...base, type: z.literal("graph"),
    data: z.object({
      nodes: z.array(z.object({ id, label, type: id, entityRef: id.optional() })).max(300),
      edges: z.array(z.object({
        id, source: id, target: id, type: id, inferred: z.boolean().optional(),
        sourceRefs: z.array(id).max(20).optional(),
      })).max(800),
    }).refine(({ nodes, edges }) => {
      const nodeIds = new Set(nodes.map(node => node.id));
      return nodeIds.size === nodes.length && unique(edges.map(edge => edge.id))
        && edges.every(edge => nodeIds.has(edge.source) && nodeIds.has(edge.target));
    }),
  }),
]);

const envelope = z.object({
  version: z.literal(1),
  revision: z.number().int().nonnegative().default(0),
  blocks: z.array(z.unknown()).max(30),
});

export type CloudMapBlock = z.infer<typeof block>;
export type CloudMapPresentation = {
  version: 1;
  revision: number;
  blocks: CloudMapBlock[];
  rejected?: number;
};

export function parseCloudMapPresentation(value: unknown): CloudMapPresentation | undefined {
  const result = envelope.safeParse(value);
  if (!result.success) return undefined;
  const blocks: CloudMapBlock[] = [];
  const seen = new Set<string>();
  for (const input of result.data.blocks) {
    const parsed = block.safeParse(input);
    if (!parsed.success || seen.has(parsed.data.id)) continue;
    seen.add(parsed.data.id);
    blocks.push(parsed.data);
  }
  return { version: 1, revision: result.data.revision, blocks, rejected: result.data.blocks.length - blocks.length };
}

export function readCloudMapPresentations(value: unknown): Record<string, CloudMapPresentation> {
  const record = z.record(id, z.unknown()).safeParse(value);
  if (!record.success) return {};
  const entries = Object.entries(record.data).flatMap(([key, input]) => {
    const parsed = parseCloudMapPresentation(input);
    return parsed ? [[key, parsed] as const] : [];
  });
  return Object.fromEntries(entries);
}

export function mergeCloudMapPresentations(
  current: Record<string, CloudMapPresentation> = {},
  incoming: Record<string, CloudMapPresentation> = {},
): Record<string, CloudMapPresentation> {
  const merged = { ...current };
  for (const [key, next] of Object.entries(incoming)) {
    if (!Object.hasOwn(merged, key) || next.revision >= merged[key].revision) {
      Object.defineProperty(merged, key, { value: next, enumerable: true, writable: true, configurable: true });
    }
  }
  return merged;
}
