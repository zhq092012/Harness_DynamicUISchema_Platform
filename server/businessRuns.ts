import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Express } from "express";
import { z } from "zod";
import { parseCloudMapPresentation, type CloudMapPresentation } from "../shared/cloudMapPresentation.ts";
import type { BusinessAccess, BusinessIdentity } from "./businessSession.js";

export const runIdentifier = z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const reference = z.string().min(1).max(160);
const context = z.object({ stepId: runIdentifier, outputKey: reference });
const question = context.extend({ question: z.string().trim().min(1).max(4000) });
const entity = context.extend({ blockId: reference, entityRef: reference });
const upstreamAnswer = z.object({ answer: z.string().trim().min(1).max(50_000), presentation: z.unknown().optional() });

type Turn = {
  id: string;
  question: string;
  answer: string;
  revision: number | null;
  presentation?: CloudMapPresentation;
};
type Run = { id: string; createdAt: number; threads: Record<string, Turn[]> };

function ownerKey(user: BusinessIdentity) {
  return createHash("sha256").update(JSON.stringify([
    user.systemId, user.businessScopeId, user.issuer, user.subjectId,
  ])).digest("hex");
}

export function businessServiceHeaders(user: BusinessIdentity, token: string): Headers {
  const headers = new Headers({
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  });
  // Encoded opaque identifiers remain safe HTTP header values even with non-ASCII scope names.
  headers.set("X-Business-System", user.systemId);
  headers.set("X-Business-Scope", encodeURIComponent(user.businessScopeId));
  headers.set("X-Business-Subject", encodeURIComponent(user.subjectId));
  headers.set("X-Business-Issuer", encodeURIComponent(user.issuer));
  return headers;
}

export function registerBusinessRuns(app: Express, access: BusinessAccess) {
  const directory = resolve(process.env.BUSINESS_RUN_DATA_DIR ?? "data/business-runs");
  const ownerPath = (user: BusinessIdentity) => resolve(directory, ownerKey(user));
  const path = (user: BusinessIdentity, id: string) => resolve(ownerPath(user), `${runIdentifier.parse(id)}.json`);
  const pending = new Set<string>();

  function read(user: BusinessIdentity, id: string): Run | undefined {
    try {
      return JSON.parse(readFileSync(path(user, id), "utf8")) as Run;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  function save(user: BusinessIdentity, run: Run) {
    mkdirSync(ownerPath(user), { recursive: true });
    const file = path(user, run.id);
    const temporary = `${file}.tmp`;
    writeFileSync(temporary, JSON.stringify(run), { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, file);
  }

  app.get("/api/business/runs", (req, res) => {
    const admin = access.authorize(req, res);
    if (!admin) return;
    let files: string[];
    try {
      files = readdirSync(ownerPath(admin.identity)).filter(file => file.endsWith(".json"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      files = [];
    }
    const runs = files.flatMap(file => {
      const run = read(admin.identity, file.slice(0, -5));
      return run ? [{ runId: run.id, createdAt: run.createdAt }] : [];
    }).sort((a, b) => b.createdAt - a.createdAt);
    res.set("Cache-Control", "no-store").json({ runs });
  });

  for (const action of ["questions", "entity"] as const) {
    app.all(`/api/business/runs/:runId/${action}`, async (req, res) => {
      const session = access.authorize(req, res);
      if (!session) return;
      if (req.method !== "POST" && (action !== "questions" || req.method !== "GET")) {
        res.sendStatus(405);
        return;
      }
      const permission = action === "entity" ? "ontology" : "ask";
      if (!session.identity.permissions.includes(permission)) { res.sendStatus(403); return; }
      const id = runIdentifier.safeParse(req.params.runId);
      const entityInput = action === "entity" ? entity.safeParse(req.body).data : undefined;
      const questionInput = action === "questions" && req.method === "POST" ? question.safeParse(req.body).data : undefined;
      const parsed = req.method === "GET" ? context.safeParse(req.query).data : entityInput ?? questionInput;
      if (!id.success || !parsed) { res.status(400).json({ error: "节点请求格式无效" }); return; }
      const url = action === "entity" ? session.config.ontologyUrl : session.config.chatUrl;
      const { stepId, outputKey } = parsed;
      const thread = JSON.stringify([stepId, outputKey]);
      const lock = JSON.stringify([ownerKey(session.identity), id.data, thread]);
      let locked = false;
      try {
        const run = read(session.identity, id.data);
        if (!run) { res.sendStatus(404); return; }
        res.set("Cache-Control", "no-store");
        const turns = run.threads[thread] ?? [];
        if (req.method === "GET") {
          res.json({ turns, available: Boolean(url) });
          return;
        }
        if (!url) { res.status(503).json({ error: "此业务系统尚未配置该服务" }); return; }
        if (action === "questions") {
          if (pending.has(lock)) { res.status(409).json({ error: "该节点已有问题正在处理" }); return; }
          pending.add(lock);
          locked = true;
        }

        const headers = businessServiceHeaders(session.identity, session.config.serviceToken);
        const signal = AbortSignal.any([session.controller.signal, AbortSignal.timeout(90_000)]);
        const upstream = await fetch(
          `${session.config.upstream.replace(/\/+$/, "")}/api/deep-analysis/runs/${id.data}/result`,
          { headers, signal, redirect: "error" },
        );
        if (!upstream.ok) { res.status(502).json({ error: "当前无法读取节点结果" }); return; }
        const result = await upstream.json() as { stages?: Array<{ step_id?: string; outputs?: Record<string, unknown>; presentations?: Record<string, unknown> }> };
        const stage = result.stages?.find(item => item.step_id === stepId);
        const summary = stage?.outputs && Object.hasOwn(stage.outputs, outputKey) ? stage.outputs[outputKey] : undefined;
        const rawPresentation = stage?.presentations && Object.hasOwn(stage.presentations, outputKey)
          ? stage.presentations[outputKey] : undefined;
        const presentation = parseCloudMapPresentation(rawPresentation);
        if (typeof summary !== "string" && !presentation) { res.sendStatus(404); return; }

        if (entityInput) {
          const { entityRef, blockId } = entityInput;
          const graph = presentation?.blocks.find(block => block.id === blockId && block.type === "graph");
          if (graph?.type !== "graph" || !graph.data.nodes.some(node => node.entityRef === entityRef)) {
            res.sendStatus(404);
            return;
          }
          const response = await fetch(url, { method: "POST", headers, signal, redirect: "error",
            body: JSON.stringify({ entityRef, runId: id.data, stepId, outputKey }) });
          if (!response.ok) { res.status(response.status === 404 ? 404 : 502).end(); return; }
          const details = z.object({ label: z.string().max(300), description: z.string().max(12_000) }).parse(await response.json());
          res.json(details);
          return;
        }

        if (!questionInput) { res.sendStatus(400); return; }
        const response = await fetch(url, { method: "POST", headers, signal, redirect: "error",
          body: JSON.stringify({
            runId: id.data, stepId, outputKey, question: questionInput.question,
            revision: presentation?.revision ?? null,
            summary: typeof summary === "string" ? summary.slice(0, 16_000) : undefined,
            presentation,
            history: turns.slice(-12).map(turn => ({
              question: turn.question, answer: turn.answer.slice(0, 4000), revision: turn.revision,
            })),
          }) });
        if (!response.ok) { res.status(502).json({ error: "问答服务暂时不可用" }); return; }
        const answer = upstreamAnswer.parse(await response.json());
        if (signal.aborted) { res.sendStatus(401); return; }
        const turn: Turn = {
          id: randomUUID(), question: questionInput.question, answer: answer.answer,
          revision: presentation?.revision ?? null, presentation: parseCloudMapPresentation(answer.presentation),
        };
        const current = read(session.identity, id.data);
        if (!current) { res.sendStatus(404); return; }
        const updated = [...(current.threads[thread] ?? []), turn];
        current.threads[thread] = updated;
        save(session.identity, current);
        res.json({ turn });
      } catch {
        res.status(502).json({ error: "业务服务未返回有效结果，请稍后重试" });
      } finally {
        if (locked) pending.delete(lock);
      }
    });
  }

  return {
    owns: (user: BusinessIdentity, id: string) => Boolean(read(user, id)),
    create: (user: BusinessIdentity, id: string) => {
      if (!read(user, id)) save(user, { id, createdAt: Date.now(), threads: {} });
    },
  };
}
