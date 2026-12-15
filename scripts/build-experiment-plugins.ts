import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const destination = process.argv[2];
if (!destination) throw new Error("provide a new output directory");
const output = resolve(destination);
await mkdir(output);
for (const kind of ["disk", "mock"]) {
  const folder = join(output, `experiment-${kind}`);
  await mkdir(folder);
  const result = await Bun.build({
    entrypoints: [
      `apps/orchestrator/src/adapters/experiment-${kind}-plugin.ts`,
    ],
    outdir: folder,
    target: "bun",
  });
  if (!result.success) throw new Error(`cannot build experiment-${kind}`);
  await writeFile(
    join(folder, "package.json"),
    JSON.stringify(
      {
        name: `experiment-${kind}`,
        version: "1.0.0",
        type: "module",
        quatilo: {
          capability: "experiments",
          version: 1,
          variables: ["EXPERIMENTS_DIRECTORY"],
          entry: `experiment-${kind}-plugin.js`,
        },
      },
      null,
      2,
    ),
  );
}
