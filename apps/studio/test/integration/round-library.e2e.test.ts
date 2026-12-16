import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { postgresFactStore } from "@quatilo/fact-log";
import { ideaYaml } from "../../src/testing/fixtures.ts";
import { admin, recreate, urlAs } from "./setup.ts";
import {
  fixtureWorkspace,
  removeFolder,
  startStudio,
  waitFor,
} from "./studio-process.ts";

const repository = resolve(import.meta.dir, "../../../..");
const pinnedImage =
  "ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a";
const testRunnerName = `test-${process.pid}`;
function credentialsPath(): string {
  const path = process.env.QUATILO_SYNTHETIC_CREDENTIALS ?? "";
  if (
    !process.env.QUATILO_SYNTHETIC_SCOPE ||
    !path.startsWith(join(repository, ".runner-test", "synthetic-run-")) ||
    !["openrouter", "opencode-go"].every(
      (name) =>
        existsSync(join(path, name)) &&
        readFileSync(join(path, name), "utf8") === "synthetic-not-a-key\n",
    )
  )
    throw new Error("isolated synthetic test credentials are required");
  return path;
}
const root = join(repository, ".runner-test", `round-library-${process.pid}`);
const workspace = fixtureWorkspace();
const runnerWorkspace = join(root, "workspace");
const sql = admin();
const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255, 42]);
const hash = createHash("sha256").update(bytes).digest("hex");
let studio: Awaited<ReturnType<typeof startStudio>>;
let runner: ReturnType<typeof Bun.spawn> | undefined;

beforeAll(async () => {
  await recreate();
  mkdirSync(root, { recursive: true });
  cpSync(
    join(repository, "apps/runner/test/fixtures/workspace"),
    runnerWorkspace,
    {
      recursive: true,
    },
  );
  mkdirSync(join(runnerWorkspace, ".opencode/skills/library-proof"), {
    recursive: true,
  });
  writeFileSync(
    join(runnerWorkspace, ".opencode/skills/library-proof/SKILL.md"),
    "---\nname: library-proof\ndescription: integration test\n---\nCheck the reference.\n",
  );
  const fields = JSON.stringify({
    fields: ideaYaml.steps[1]?.fields.map((field) => ({
      ...field,
      value: `Synthetic ${field.name}`,
    })),
  });
  writeFileSync(
    join(runnerWorkspace, "scripts/library-proof.sh"),
    `#!/bin/sh
set -eu
file=$(find /run/versions -path '*/library/*/reference.png' -type f)
test -n "$file"
test "$(sha256sum "$file" | cut -d ' ' -f 1)" = "${hash}"
test -z "$(find /run/versions -path '*/library/*/later.txt' -type f)"
printf '%s' '${fields}' > /run/output/files/fields.json
mkdir -p /run/output/files/files
mkdir -p /run/output/files/files
printf 'snapshot verified\\n' > /run/output/files/files/proof.txt
`,
  );
  writeFileSync(
    join(workspace, "models.yaml"),
    JSON.stringify({
      version: 1,
      default: { model: "synthetic/main" },
      fallback: { model: "synthetic/go" },
    }),
  );
  writeFileSync(
    join(workspace, "opencode.json"),
    JSON.stringify({
      provider: { synthetic: {} },
    }),
  );
  writeFileSync(
    join(workspace, "flows/idea.yaml"),
    JSON.stringify({
      ...ideaYaml,
      steps: ideaYaml.steps.map((step, index) =>
        index === 0
          ? {
              ...step,
              fields: step.fields.map((field) => ({
                ...field,
                readOnly: true,
                required: false,
              })),
            }
          : { ...step, skills: { ...step.skills, start: "library-proof" } },
      ),
    }),
  );
  studio = await startStudio(workspace);
  await studio.signIn("ana");
}, 30_000);

afterAll(async () => {
  if (runner && runner.exitCode === null) {
    runner.kill("SIGTERM");
    await runner.exited;
  }
  await studio?.stop();
  removeFolder(workspace);
  rmSync(root, { recursive: true, force: true });
}, 60_000);

test("the real Runner receives the frozen binary after selection changes and its result is admitted", async () => {
  const started = await studio.call("POST", "/flow-runs", "ana", {
    flow: "idea",
  });
  expect(started.status).toBe(201);
  const artifact = started.body.artifact as string;
  const flowRun = started.body.flowRun as string;
  async function upload(
    name: string,
    content: Uint8Array<ArrayBuffer>,
    type: string,
  ) {
    const form = new FormData();
    form.set("operationId", crypto.randomUUID());
    form.set("name", name);
    form.set("file", new File([content], name, { type }));
    const response = await fetch(`${studio.base}/artifacts/${artifact}/files`, {
      method: "POST",
      headers: { authorization: `Bearer ${studio.tokens.get("ana")}` },
      body: form,
    });
    expect(response.status).toBe(201);
    return (await response.json()) as { id: string; selectionRevision: number };
  }
  const original = await upload("reference.png", bytes, "image/png");
  expect(
    (
      await studio.call(
        "POST",
        `/flow-runs/${flowRun}/steps/describe/reactions`,
        "ana",
        {
          version: 1,
          reaction: "approve",
          selectionRevision: original.selectionRevision,
        },
      )
    ).body,
  ).toEqual({ state: "finished" });
  expect(
    (
      await studio.call(
        "PUT",
        `/artifacts/${artifact}/files/${original.id}/consideration`,
        "ana",
        {
          operationId: crypto.randomUUID(),
          considered: false,
        },
      )
    ).status,
  ).toBe(200);
  await upload(
    "later.txt",
    new TextEncoder().encode("later selection"),
    "text/plain",
  );

  const runs = join(root, "runs");
  mkdirSync(runs);
  const config = join(root, "runner.json");
  writeFileSync(
    config,
    JSON.stringify({
      name: `${testRunnerName}-library`,
      image: pinnedImage,
      runsFolder: runs,
      credentialsFolder: credentialsPath(),
      memoryMiB: 1024,
      cpus: 1,
      processLimit: 256,
      unreachableGraceSeconds: 60,
    }),
  );
  runner = Bun.spawn(
    [
      "bun",
      join(repository, "apps/runner/src/main.ts"),
      "serve",
      "--config",
      config,
      "--workspace",
      runnerWorkspace,
    ],
    {
      env: { ...process.env, DATABASE_URL: urlAs("components") },
      stdout: "ignore",
      stderr: "inherit",
    },
  );
  const result = await waitFor(
    () => studio.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana"),
    (answer) =>
      ["open", "failed"].includes(
        (answer.body.step as { state: string }).state,
      ),
    240_000,
  );
  if ((result.body.step as { state: string }).state === "failed") {
    console.error("round failed:", JSON.stringify(result.body));
    const facts = postgresFactStore(sql);
    const failed = await facts.transaction(async (tx) => ({
      commit: false,
      result: (await facts.ofFlowRun(tx, flowRun)).filter(
        (fact) => fact.type === "round.failed",
      ),
    }));
    console.error("round failure details:", JSON.stringify(failed));
  }
  expect((result.body.step as { state: string }).state).toBe("open");
  const [ending] = await sql<{ ending: string }[]>`
    select ri.ending from quatilo.round_items ri
    join quatilo.rounds r on r.id = ri.round
    where r.flow_run = ${flowRun} and r.step_index = 1
    order by ri.seq desc limit 1`;
  expect(ending?.ending).toBe("recorded");
  const files = await studio.call("GET", `/artifacts/${artifact}/files`, "ana");
  expect(files.body.files).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: original.id, considered: false }),
      expect.objectContaining({ name: "later.txt", considered: true }),
      expect.objectContaining({ name: "proof.txt", considered: true }),
    ]),
  );
  expect(JSON.stringify(result.body)).not.toContain("sha256:");
}, 270_000);
