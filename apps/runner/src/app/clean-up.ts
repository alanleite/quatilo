// What `serve` does at start, before anything else (spec 006, FR-010 to
// FR-013): removes the containers and run folders an earlier `serve` of its
// name left behind, and only those. The caller holds the name's lock, so no
// other `serve` of that name runs on the machine. Every removal and every
// failure is reported; none stops the Runner, and the queue is never touched.
import { leftoverLabels } from "../domain/identity.ts";
import { containerName } from "../domain/names.ts";
import type { Containers, RunFolders } from "../ports.ts";

export type CleanUpInput = Readonly<{
  containers: Containers;
  runFolders: RunFolders;
  /** The Runner's name; the run folders know their owner. */
  name: string;
  /** A message for standard error. */
  report: (message: string) => void;
}>;

export type CleanUpSummary = Readonly<{
  containersRemoved: readonly string[];
  foldersRemoved: readonly string[];
  failures: number;
}>;

export async function cleanUp(input: CleanUpInput): Promise<CleanUpSummary> {
  const { containers, runFolders, report } = input;
  const containersRemoved: string[] = [];
  const foldersRemoved: string[] = [];
  let failures = 0;
  const fail = (message: string) => {
    failures += 1;
    report(message);
  };

  /** Containers that may still run, so their run folders stay. */
  const stillThere = new Set<string>();
  const listed = await containers.listLabelled(leftoverLabels(input.name));
  if (listed === "failed")
    fail("cleanup: the leftover containers could not be listed");
  else
    for (const name of listed) {
      const removed = await containers.remove(name);
      const left = removed === "removed" ? await containers.list(name) : null;
      if (left !== null && left !== "failed" && left.length === 0) {
        containersRemoved.push(name);
        report(`cleanup: removed the leftover container ${name}`);
      } else {
        stillThere.add(name);
        fail(
          `cleanup: the leftover container ${name} could not be ${
            removed === "removed" ? "proven gone" : "removed"
          }`,
        );
      }
    }

  const folders = await runFolders.leftovers();
  if (folders === "failed")
    fail("cleanup: the leftover run folders could not be listed");
  else
    for (const name of folders) {
      // A container that may still run can still write in its folder.
      const [runId, attempt] = [
        name.slice(0, name.lastIndexOf("-")),
        Number(name.slice(name.lastIndexOf("-") + 1)),
      ];
      if (
        listed === "failed" ||
        stillThere.has(containerName({ runId, attempt }))
      ) {
        fail(
          `cleanup: the leftover run folder ${runFolders.path(name)} is kept, since its container may still run`,
        );
        continue;
      }
      const removed = await runFolders.removeLeftover(name);
      if (removed === "removed") {
        foldersRemoved.push(name);
        report(
          `cleanup: removed the leftover run folder ${runFolders.path(name)}`,
        );
      } else
        fail(
          `cleanup: the leftover run folder ${runFolders.path(name)} could not be removed`,
        );
    }

  return { containersRemoved, foldersRemoved, failures };
}
