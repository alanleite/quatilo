// The step request and the result as local files: reads `--step`, writes
// `--out` once. The result goes to a temporary file beside `--out` and is
// linked onto its name, which fails when the name exists, so an existing
// result is never replaced and the name never holds a partial result.
import { randomUUID } from "node:crypto";
import { link, open, readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { StepRead } from "../domain/observed.ts";
import type { WorkSource } from "../ports.ts";

const code = (error: unknown): string | undefined =>
  (error as { code?: string } | null)?.code;

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

export function createLocalWorkSource(
  paths: Readonly<{ step: string; out: string }>,
): WorkSource {
  const read = async (): Promise<StepRead> => {
    let text: string;
    try {
      text = await readFile(paths.step, "utf8");
    } catch (error) {
      return {
        kind: "unreadable",
        reason: `${paths.step} cannot be read: ${reasonOf(error)}`,
      };
    }
    try {
      return { kind: "read", raw: JSON.parse(text) as unknown };
    } catch (error) {
      return {
        kind: "unreadable",
        reason: `${paths.step} is not JSON: ${reasonOf(error)}`,
      };
    }
  };

  return {
    async next() {
      return { step: await read(), item: null, lease: null };
    },

    // A local step has no lease to keep.
    async renew() {
      return { kind: "renewed", leftMs: null };
    },

    async finish(_claim, result) {
      const temp = join(
        dirname(paths.out),
        `.${basename(paths.out)}.tmp-${randomUUID()}`,
      );
      try {
        const file = await open(temp, "wx", 0o644);
        try {
          await file.writeFile(`${JSON.stringify(result, null, 2)}\n`);
          await file.sync();
        } finally {
          await file.close();
        }
        await link(temp, paths.out);
        return { kind: "written" };
      } catch (error) {
        if (code(error) === "EEXIST") return { kind: "exists" };
        return { kind: "failed", reason: reasonOf(error) };
      } finally {
        await rm(temp, { force: true }).catch(() => undefined);
      }
    },
  };
}
