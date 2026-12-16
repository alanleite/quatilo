import { afterAll, beforeAll, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { postgresFactStore } from "@quatilo/fact-log";
import { ideaYaml } from "../../src/testing/fixtures.ts";
import { admin, pool, recreate, urlAs } from "./setup.ts";
import {
  fixtureWorkspace,
  removeFolder,
  runnerDouble,
  startStudio,
  waitFor,
} from "./studio-process.ts";

const inspect = admin();
const factStore = postgresFactStore(inspect);
const runner = runnerDouble(pool(urlAs("components")));
const workspace = fixtureWorkspace();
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
        : step,
    ),
  }),
);
let studio: Awaited<ReturnType<typeof startStudio>>;

beforeAll(async () => {
  await recreate();
  studio = await startStudio(workspace);
  await studio.signIn("ana");
}, 30_000);

afterAll(async () => {
  await studio?.stop();
  removeFolder(workspace);
});

const fields = JSON.stringify({
  fields: [
    {
      name: "problem",
      component: "textarea",
      props: { label: "Problem" },
      readOnly: true,
      required: true,
      value: "Slow",
    },
    {
      name: "audience",
      component: "textarea",
      props: { label: "Audience" },
      readOnly: true,
      required: true,
      value: "Buyers",
    },
  ],
});

async function upload(artifact: string, name: string, text: string) {
  const form = new FormData();
  form.set("operationId", crypto.randomUUID());
  form.set("name", name);
  form.set("file", new File([text], name, { type: "text/plain" }));
  const response = await fetch(`${studio.base}/artifacts/${artifact}/files`, {
    method: "POST",
    headers: { authorization: `Bearer ${studio.tokens.get("ana")}` },
    body: form,
  });
  return { status: response.status, body: await response.json() };
}

async function setupRound() {
  const started = await studio.call("POST", "/flow-runs", "ana", {
    flow: "idea",
  });
  const artifact = started.body.artifact as string;
  const flowRun = started.body.flowRun as string;
  const approved = await studio.call(
    "POST",
    `/flow-runs/${flowRun}/steps/describe/reactions`,
    "ana",
    {
      version: 1,
      reaction: "approve",
    },
  );
  expect(approved.body).toEqual({ state: "finished" });
  const claim = await runner.claim();
  expect(claim).not.toBeNull();
  if (claim === null) throw new Error("no round work");
  for (let i = 0; i < 19; i++) {
    expect((await upload(artifact, `seed-${i}.txt`, `seed ${i}`)).status).toBe(
      201,
    );
  }
  return { artifact, flowRun, claim };
}

async function state(artifact: string, flowRun: string) {
  const files = await inspect<{ name: string; considered: boolean }[]>`
    select name, considered from quatilo.artifact_files where artifact = ${artifact} order by name`;
  const [versions] = await inspect<{ n: number }[]>`
    select count(*)::int as n from quatilo.versions where flow_run = ${flowRun} and step_index = 1`;
  const [actions] = await inspect<{ n: number }[]>`
    select count(*)::int as n from quatilo.artifact_file_actions where artifact = ${artifact}`;
  const facts = await factStore.transaction(async (tx) => ({
    commit: false,
    result: (await factStore.ofArtifact(tx, artifact)).filter(
      (fact) =>
        fact.type === "artifact.file-changed" ||
        fact.type === "artifact-file.added",
    ).length,
  }));
  return { files, versions: versions?.n, actions: actions?.n, facts };
}

async function ending(workItem: string) {
  return waitFor(
    async () =>
      (
        await inspect<{ ending: string | null; problems: unknown }[]>`
      select ending, problems from quatilo.round_items where work_item = ${workItem}`
      )[0],
    (row) => row?.ending === "recorded" || row?.ending === "invalid",
  );
}

async function finishRetries(flowRun: string) {
  for (let i = 0; i < 2; i++) {
    const claim = await waitFor(
      () => runner.claim(),
      (item) => item !== null,
    );
    if (claim === null) throw new Error("no retry work");
    expect(claim.flowRun).toBe(flowRun);
    await runner.finish(claim, { diagnostic: "session-error" });
  }
  await waitFor(
    () => studio.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana"),
    (answer) => (answer.body.step as { state: string }).state === "failed",
  );
}

test("a batch exceeding the one remaining slot rolls back even its first candidate", async () => {
  const { artifact, flowRun, claim } = await setupRound();
  const before = await state(artifact, flowRun);
  await runner.finish(claim, {
    files: {
      "fields.json": fields,
      "files/first.txt": "batch first",
      "files/second.txt": "batch second",
    },
  });
  const result = await ending(claim.id);
  expect(result?.ending).toBe("invalid");
  expect(JSON.stringify(result?.problems)).toContain(
    "too many considered files",
  );
  expect(await state(artifact, flowRun)).toEqual(before);
  expect(before.files).toHaveLength(19);
  expect(before.versions).toBe(0);
  await finishRetries(flowRun);
}, 30_000);

test("upload takes the last slot: the generated batch is refused without partial writes", async () => {
  const { artifact, flowRun, claim } = await setupRound();
  expect((await upload(artifact, "human.txt", "human winner")).status).toBe(
    201,
  );
  const before = await state(artifact, flowRun);
  await runner.finish(claim, {
    files: {
      "fields.json": fields,
      "files/first.txt": "new one",
      "files/second.txt": "new two",
    },
  });
  const result = await ending(claim.id);
  expect(result?.ending).toBe("invalid");
  expect(JSON.stringify(result?.problems)).toContain(
    "too many considered files",
  );
  expect(await state(artifact, flowRun)).toEqual(before);
  expect(before.files).toHaveLength(20);
  expect(before.versions).toBe(0);
  await finishRetries(flowRun);
}, 30_000);

test("round takes the last slot once for duplicate output hashes; the later upload is refused", async () => {
  const { artifact, flowRun, claim } = await setupRound();
  await runner.finish(claim, {
    files: {
      "fields.json": fields,
      "files/one/generated.txt": "generated winner",
      "files/two/duplicate.txt": "generated winner",
    },
  });
  expect((await ending(claim.id))?.ending).toBe("recorded");
  const before = await state(artifact, flowRun);
  expect(before.files).toHaveLength(20);
  expect(
    before.files.filter((file) => file.name === "generated.txt"),
  ).toHaveLength(1);
  expect(before.versions).toBe(1);
  expect(before.actions).toBe(20);
  expect(before.facts).toBe(20);
  const rejected = await upload(artifact, "human.txt", "human loser");
  expect(rejected.body.error?.code).toBe("library-full");
  expect(await state(artifact, flowRun)).toEqual(before);
}, 30_000);

test("simultaneous upload and result commit exactly one last-slot admission", async () => {
  const { artifact, flowRun, claim } = await setupRound();
  const [human] = await Promise.all([
    upload(artifact, "human.txt", "human concurrent"),
    runner.finish(claim, {
      files: {
        "fields.json": fields,
        "files/generated.txt": "generated concurrent",
      },
    }),
  ]);
  const result = await ending(claim.id);
  const saved = await state(artifact, flowRun);
  expect(saved.files).toHaveLength(20);
  expect(saved.files.filter((file) => file.considered)).toHaveLength(20);
  expect(saved.actions).toBe(20);
  expect(saved.facts).toBe(20);
  if (human.status === 201) {
    expect(result?.ending).toBe("invalid");
    expect(JSON.stringify(result?.problems)).toContain(
      "too many considered files",
    );
    expect(saved.versions).toBe(0);
    expect(saved.files.some((file) => file.name === "generated.txt")).toBe(
      false,
    );
    await finishRetries(flowRun);
  } else {
    expect(human.body.error?.code).toBe("library-full");
    expect(result?.ending).toBe("recorded");
    expect(saved.versions).toBe(1);
    expect(saved.files.some((file) => file.name === "human.txt")).toBe(false);
  }
}, 30_000);

test("only files/ output enters the library, once across rounds, and person files keep their state", async () => {
  const started = await studio.call("POST", "/flow-runs", "ana", {
    flow: "idea",
  });
  const artifact = started.body.artifact as string;
  const flowRun = started.body.flowRun as string;
  await studio.call(
    "POST",
    `/flow-runs/${flowRun}/steps/describe/reactions`,
    "ana",
    { version: 1, reaction: "approve" },
  );
  expect((await upload(artifact, "brief.txt", "person brief")).status).toBe(
    201,
  );
  const shape = `/flow-runs/${flowRun}/steps/shape`;
  for (const round of [1, 2, 3]) {
    const claim = await waitFor(
      () => runner.claim(),
      (item) => item !== null,
    );
    if (claim === null) throw new Error("no round work");
    await runner.finish(claim, {
      files: {
        "fields.json": fields,
        "spec.md": `# Spec ${round}`,
        "rollout.json": `{"round":${round}}`,
        "files/analysis.md": "# Market analysis",
      },
    });
    expect((await ending(claim.id))?.ending).toBe("recorded");
    const open = await studio.call("GET", shape, "ana");
    expect(
      (open.body.consideredFiles as { name: string }[])
        .map((f) => f.name)
        .toSorted(),
    ).toEqual(["analysis.md", "brief.txt"]);
    const reacted = await studio.call("POST", `${shape}/reactions`, "ana", {
      version: round,
      reaction: round < 3 ? "request-revision" : "approve",
      selectionRevision: open.body.selectionRevision,
    });
    expect(reacted.body).toEqual({
      state: round < 3 ? "writing" : "finished",
    });
  }
  const saved = await state(artifact, flowRun);
  expect([...saved.files]).toEqual([
    { name: "analysis.md", considered: true },
    { name: "brief.txt", considered: true },
  ]);
  expect(saved.versions).toBe(3);
  expect(saved.actions).toBe(2);
  expect(saved.facts).toBe(2);
  const [paths] = await inspect<{ paths: string[] }[]>`
    select array_agg(distinct path order by path) as paths
    from quatilo.version_files where flow_run = ${flowRun} and step_index = 1`;
  expect(paths?.paths).toEqual([
    "fields.json",
    "files/analysis.md",
    "rollout.json",
    "spec.md",
  ]);
  const finished = await studio.call("GET", shape, "ana");
  expect(finished.body.step).toMatchObject({ state: "finished" });
  expect(
    (finished.body.consideredFiles as { name: string }[])
      .map((f) => f.name)
      .toSorted(),
  ).toEqual(["analysis.md", "brief.txt"]);
}, 30_000);
