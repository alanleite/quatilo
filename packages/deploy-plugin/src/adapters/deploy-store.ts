import { mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decide, type State } from "../domain/deploy.ts";
import type { DeployStore } from "../ports.ts";

function parseState(value: unknown): State {
  if (!Array.isArray(value)) throw new Error("invalid deploy state");
  const seen = new Set<string>();
  for (const action of value) {
    const target = action?.target;
    if (
      !action ||
      typeof action !== "object" ||
      !["deploy", "rollback"].includes(action.operation) ||
      !target ||
      typeof target !== "object" ||
      !["service", "environment", "version", "operationId"].every(
        (key) => typeof target[key] === "string" && target[key].length > 0,
      ) ||
      seen.has(target.operationId)
    )
      throw new Error("invalid deploy state");
    seen.add(target.operationId);
  }
  return value as State;
}

export function createDiskDeployStore(folder: string): DeployStore {
  const lock = join(folder, "lock");
  const file = join(folder, "state.json");
  return {
    async apply(operation, target) {
      await mkdir(folder, { recursive: true });
      await mkdir(lock);
      try {
        let state: State;
        try {
          state = parseState(JSON.parse(await readFile(file, "utf8")));
        } catch (error) {
          if ((error as { code?: string }).code !== "ENOENT") throw error;
          state = [];
        }
        const result = decide(state, operation, target);
        if (result.state !== state) {
          const temporary = join(folder, "state.pending");
          await writeFile(temporary, JSON.stringify(result.state), {
            flag: "w",
          });
          await rename(temporary, file);
        }
        return result.outcome;
      } finally {
        await rmdir(lock);
      }
    },
  };
}
