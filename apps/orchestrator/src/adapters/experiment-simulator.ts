import { mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { capabilityRequests } from "@quatilo/contracts";
import { z } from "zod";
import { simulateExperiment } from "../domain/experiment-simulation.ts";
import type { ExperimentSimulator } from "../ports.ts";

const persisted = z
  .strictObject({
    operations: z.array(
      z.union([
        capabilityRequests.experiments.configure.extend({
          observedAt: z.iso.datetime(),
        }),
        capabilityRequests.experiments.configureSplit.safeExtend({
          observedAt: z.iso.datetime(),
        }),
        capabilityRequests.experiments.end.extend({
          kind: z.literal("end"),
          state: z.enum(["ended", "unknown"]),
          observedAt: z.iso.datetime(),
        }),
      ]),
    ),
  })
  .refine(
    ({ operations }) =>
      new Set(operations.map((item) => item.operationId)).size ===
      operations.length,
  );

export function createDiskExperimentSimulator(
  directory: string,
): ExperimentSimulator {
  return {
    async invoke(request, now) {
      const lock = join(directory, "lock");
      try {
        await mkdir(lock);
      } catch {
        return null;
      }
      try {
        const file = join(directory, "state.json");
        let text: string;
        try {
          text = await readFile(file, "utf8");
        } catch (error) {
          if ((error as { code?: string }).code !== "ENOENT") return null;
          text = '{"operations":[]}';
        }
        const state = persisted.safeParse(JSON.parse(text));
        if (!state.success) return null;
        const result = simulateExperiment(state.data, request, now);
        if (!result) return null;
        if (result.state !== state.data) {
          const temporary = join(directory, "state.tmp");
          await writeFile(temporary, JSON.stringify(result.state));
          await rename(temporary, file);
        }
        return result.data;
      } catch {
        return null;
      } finally {
        await rmdir(lock);
      }
    },
  };
}
