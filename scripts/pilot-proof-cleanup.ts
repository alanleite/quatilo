import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

export const pilotWorker = (command: string, preload: string) =>
  command.includes("--test-worker") && command.includes(preload);

export async function cleanupStudio(
  root: string,
  registrations: readonly string[],
  group: number,
  removeDocker: (args: string[]) => boolean,
): Promise<boolean> {
  const groups = [
    group,
    ...registrations.filter((pid) => /^[1-9]\d*$/.test(pid)).map(Number),
  ];
  let active: number[] = [];
  for (let attempt = 0; attempt < 200; attempt++) {
    active = groups.filter((id) => {
      try {
        process.kill(-id, 0);
        return true;
      } catch (error) {
        if ((error as { code?: string }).code !== "ESRCH") throw error;
        return false;
      }
    });
    if (active.length === 0) break;
    await Bun.sleep(100);
  }
  if (active.length > 0) {
    console.error(
      `Pilot proof: process groups ${active.join(", ")} remain; test resources retained`,
    );
    return false;
  }

  let clean = true;
  for (const pid of registrations) {
    if (!/^[1-9]\d*$/.test(pid)) {
      clean = false;
      continue;
    }
    const data = join(root, ".studio-test", `e2e-${pid}`);
    const workspace = join(root, ".studio-test", `workspace-${pid}`);
    const stateFile = join(data, "state.json");
    if (existsSync(stateFile)) {
      let state: { id?: unknown; workspace?: unknown };
      try {
        state = JSON.parse(readFileSync(stateFile, "utf8"));
        if (
          typeof state.id !== "string" ||
          !/^[0-9a-f]{12}$/.test(state.id) ||
          state.workspace !== workspace
        )
          throw new Error("invalid test ownership");
      } catch {
        console.error(
          `Pilot proof: invalid state in ${data}; resources retained`,
        );
        clean = false;
        continue;
      }
      const name = `quatilo-up-${state.id}`;
      let removed = true;
      for (const args of [
        ["rm", "--force", name],
        ["volume", "rm", "--force", name],
      ]) {
        if (!removeDocker(args)) {
          removed = false;
          clean = false;
          break;
        }
      }
      if (!removed) continue;
    }
    rmSync(data, { recursive: true, force: true });
    rmSync(workspace, { recursive: true, force: true });
  }
  return clean;
}
