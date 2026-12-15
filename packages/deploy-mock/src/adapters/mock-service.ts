import { mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DeployStore } from "@quatilo/deploy-plugin";

type Operation = "deploy" | "rollback";
type Target = Parameters<DeployStore["apply"]>[1];
type RecordEntry = Readonly<{ operation: Operation; target: Target }>;

function readRecords(value: unknown): Map<string, RecordEntry> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("invalid mock service state");
  const result = new Map<string, RecordEntry>();
  for (const [id, entry] of Object.entries(value)) {
    const target = entry?.target;
    if (
      !entry ||
      typeof entry !== "object" ||
      (entry.operation !== "deploy" && entry.operation !== "rollback") ||
      !target ||
      typeof target !== "object" ||
      !["service", "environment", "version", "operationId"].every(
        (key) => typeof target[key] === "string" && target[key].length > 0,
      ) ||
      target.operationId !== id
    )
      throw new Error("invalid mock service record");
    result.set(id, entry as RecordEntry);
  }
  return result;
}

export function createMockService(
  folder: string,
): (...args: Parameters<DeployStore["apply"]>) => Promise<unknown> {
  const lock = join(folder, "mock-service.lock");
  const file = join(folder, "mock-service.json");
  return async (operation, target) => {
    await mkdir(folder, { recursive: true });
    await mkdir(lock);
    try {
      let records: Map<string, RecordEntry>;
      try {
        records = readRecords(JSON.parse(await readFile(file, "utf8")));
      } catch (error) {
        if ((error as { code?: string }).code !== "ENOENT") throw error;
        records = new Map();
      }
      const current = records.get(target.operationId);
      const matches =
        current?.target.service === target.service &&
        current.target.environment === target.environment &&
        current.target.version === target.version;
      if (operation === "observe") return matches ? "applied" : "unknown";
      if (current)
        return matches && current.operation === operation
          ? "applied"
          : "conflict";
      records.set(target.operationId, { operation, target });
      const pending = join(folder, "mock-service.pending");
      await writeFile(pending, JSON.stringify(Object.fromEntries(records)));
      await rename(pending, file);
      return "applied";
    } finally {
      await rmdir(lock);
    }
  };
}
