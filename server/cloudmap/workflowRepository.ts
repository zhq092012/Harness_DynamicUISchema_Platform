/**
 * Workflow 持久化。
 * 开发环境把整库写到 data/cloudmap-workflow.json。
 * 这是开发阶段文件库，不是生产数据库，也不是浏览器 localStorage。
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  emptyWorkflowDatabase,
  type WorkflowDatabase,
} from "./workflowModel.ts";

/**
 * Run、Step、Artifact、Selection 的读写边界。
 */
export interface WorkflowRepository {
  /**
   * 读取整库副本。
   */
  load(): Promise<WorkflowDatabase>;
  /**
   * 替换整库。
   *
   * @param database - 新状态
   */
  save(database: WorkflowDatabase): Promise<void>;
}

/**
 * 测试和单次进程使用的内存库。
 */
export class MemoryWorkflowRepository implements WorkflowRepository {
  private database = emptyWorkflowDatabase();

  /**
   * @param initial - 初始数据
   */
  constructor(initial?: WorkflowDatabase) {
    if (initial) {
      this.database = structuredClone(initial);
    }
  }

  /**
   * 返回深拷贝，避免调用方绕过 save 改库。
   */
  async load(): Promise<WorkflowDatabase> {
    return structuredClone(this.database);
  }

  /**
   * @param database - 新状态
   */
  async save(database: WorkflowDatabase): Promise<void> {
    this.database = structuredClone(database);
  }
}

/**
 * 开发阶段 JSON 文件库。写入使用临时文件替换，避免读到半截 JSON。
 */
export class FileWorkflowRepository implements WorkflowRepository {
  private readonly filePath: string;

  /**
   * @param filePath - JSON 文件绝对或相对路径
   */
  constructor(filePath: string) {
    this.filePath = filePath;
  }

  /**
   * 文件不存在时返回空库。结构不对时抛出，不用空库掩盖损坏。
   */
  async load(): Promise<WorkflowDatabase> {
    try {
      const raw = readFileSync(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<WorkflowDatabase>;
      if (!Array.isArray(parsed.runs) || !Array.isArray(parsed.steps) || !Array.isArray(parsed.artifacts) || !Array.isArray(parsed.selections)) {
        throw new Error(`Workflow 文件结构不完整: ${this.filePath}`);
      }
      return {
        runs: parsed.runs,
        steps: parsed.steps,
        artifacts: parsed.artifacts,
        selections: parsed.selections,
      };
    } catch (error) {
      if (isMissingFile(error)) {
        return emptyWorkflowDatabase();
      }
      throw error;
    }
  }

  /**
   * @param database - 新状态
   */
  async save(database: WorkflowDatabase): Promise<void> {
    mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.tmp`;
    writeFileSync(temporary, JSON.stringify(database, null, 2), "utf8");
    renameSync(temporary, this.filePath);
  }
}

/**
 * 默认开发库路径。
 */
export function defaultWorkflowStorePath(): string {
  return path.resolve(process.cwd(), "data", "cloudmap-workflow.json");
}

/**
 * @param error - 文件系统错误
 */
function isMissingFile(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
