// What a round sends (spec 012, User Story 1): the workspace's round text,
// if `studio.yaml` names one, then the request as JSON, the same object as
// the work item's input; Studio adds no sentence of its own.
import { describe, expect, test } from "bun:test";
import { attachFile, setFileConsidered } from "../../src/app/library.ts";
import { ideaYaml, optionsYaml } from "../../src/testing/fixtures.ts";
import { ideaAtShape, type Studio, shapedFields, studio } from "./harness.ts";

type Payload = {
  session: { instructions: string };
  input: Record<string, unknown> & {
    history: { files: string[] }[];
    finishedSteps: { step: string; files: string[] }[];
    output: string;
  };
};

const payloadOf = (s: Studio, n: number) =>
  s.work()[n]?.event.payload as unknown as Payload;

async function withText(text: string | null) {
  const s = studio();
  if (text !== null) {
    s.workspace.files.options = {
      parsed: { ...structuredClone(optionsYaml), instructions: "round.md" },
    };
    s.workspace.files.texts = { "round.md": text };
  }
  await s.signIn("ana");
  const { flowRun } = await ideaAtShape(s);
  return { s, shape: `/flow-runs/${flowRun}/steps/shape` };
}

/** Records version 1 with two files, then asks for a revision: the second work item. */
async function revise(s: Studio, shape: string) {
  await s.endItem(s.work()[0]?.event.id as string, {
    kind: "completed",
    files: { "fields.json": shapedFields(), "notes/idea.md": "# Notes" },
  });
  const current = await s.call("GET", shape, "ana");
  const reacted = await s.call("POST", `${shape}/reactions`, "ana", {
    version: 1,
    reaction: "request-revision",
    selectionRevision: current.body.selectionRevision,
  });
  expect(reacted.body).toEqual({ state: "writing" });
}

describe("the instructions of a round", () => {
  test("without a round text they are the request's JSON alone, the work item's input", async () => {
    const { s } = await withText(null);
    const payload = payloadOf(s, 0);
    expect(payload.session.instructions).toBe(JSON.stringify(payload.input));
    expect(JSON.parse(payload.session.instructions)).toEqual(payload.input);
  });

  test("with a round text they are the text without its trailing white space, a blank line and the JSON", async () => {
    const { s } = await withText("# Rounds\n\nWrite fields.json.\n\n");
    const payload = payloadOf(s, 0);
    expect(payload.session.instructions).toBe(
      `# Rounds\n\nWrite fields.json.\n\n${JSON.stringify(payload.input)}`,
    );
  });

  test("an edited round text is sent by the next round", async () => {
    const { s, shape } = await withText("First text.");
    s.workspace.files.texts = { "round.md": "Second text." };
    await revise(s, shape);
    expect(
      payloadOf(s, 1).session.instructions.startsWith("Second text.\n\n{"),
    ).toBe(true);
  });

  test("a round text that cannot be read fails the round at once, spending nothing", async () => {
    const s = studio();
    await s.signIn("ana");
    const { flowRun } = await ideaAtShape(s, "ana", () => {
      s.workspace.files.options = {
        parsed: { ...structuredClone(optionsYaml), instructions: "round.md" },
      };
    });
    expect(s.work()).toHaveLength(0);
    const step = (
      await s.call("GET", `/flow-runs/${flowRun}/steps/shape`, "ana")
    ).body;
    expect(step.step).toMatchObject({ state: "failed" });
    expect(step.round).toMatchObject({ attempts: 0 });
    const failed = s
      .committed()
      .facts.find((f) => f.type === "round.failed") as unknown as {
      payload: { problems: string[] };
    };
    expect(failed.payload.problems.join(" ")).toContain(
      "the round text round.md that studio.yaml names cannot be read",
    );
  });
});

describe("the request's data", () => {
  test("a version-only file stays in the frozen manifest when later attached and disregarded", async () => {
    const { s, shape } = await withText(null);
    const artifactId = (await s.call("GET", shape, "ana")).body
      .artifact as string;
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    const content = "legacy version-only file";
    const hash = s.content.put(content);
    await s.ports.store.transaction(async (tx) => {
      const artifact = tx.state.artifacts.get(artifactId);
      if (!artifact) throw new Error("artifact not found");
      tx.state.artifacts.set(artifactId, {
        ...artifact,
        runs: artifact.runs.map((run) => ({
          ...run,
          versions: run.versions.map((version) =>
            run.flow.steps[version.stepIndex]?.id === "shape" &&
            version.number === 1
              ? {
                  ...version,
                  files: [
                    ...version.files,
                    { path: "legacy.txt", hash, size: content.length },
                  ],
                }
              : version,
          ),
        })),
      });
      return { commit: true, result: null };
    });
    expect(
      s
        .committed()
        .artifacts.get(artifactId)
        ?.library.files.some((file) => file.hash === hash),
    ).toBe(false);
    expect(
      (
        await s.call("POST", `${shape}/reactions`, "ana", {
          version: 1,
          reaction: "request-revision",
        })
      ).status,
    ).toBe(201);
    const initial = payloadOf(s, 1) as unknown as {
      input: { history: { files: string[] }[] };
      versions: { name: string; files: { path: string; hash: string }[] }[];
    };
    expect(initial.input.history[0]?.files).toContain(
      "/run/versions/r1-shape-1/legacy.txt",
    );
    expect(
      initial.versions.find((v) => v.name === "r1-shape-1")?.files,
    ).toContainEqual({ path: "legacy.txt", hash });
    const attached = await attachFile(s.ports, {
      artifact: artifactId,
      person: "ana",
      operationId: "attach-legacy",
      name: "legacy.txt",
      declaredType: "text/plain",
      bytes: new TextEncoder().encode(content),
    });
    if ("kind" in attached) throw new Error("attachment refused");
    await setFileConsidered(s.ports, {
      artifact: artifactId,
      person: "ana",
      operationId: "disregard-legacy",
      file: attached.id,
      considered: false,
    });
    expect(
      s
        .committed()
        .artifacts.get(artifactId)
        ?.library.files.find((file) => file.id === attached.id),
    ).toMatchObject({ hash, considered: false });
    await s.endItem(s.work()[1]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": "invalid" },
    });
    const retry = payloadOf(s, 2) as unknown as typeof initial;
    expect(retry.input.history[0]?.files).toEqual(
      initial.input.history[0]?.files,
    );
    expect(retry.versions).toEqual(initial.versions);
  });

  test("freezes library and filtered prior manifests across a retry", async () => {
    const { s, shape } = await withText(null);
    const artifact = (await s.call("GET", shape, "ana")).body
      .artifact as string;
    await s.endItem(s.work()[0]?.event.id as string, {
      kind: "completed",
      files: {
        "fields.json": shapedFields(),
        "notes/hidden.md": "hide me",
        "preview.htm": "hide me",
      },
    });
    const hidden = await attachFile(s.ports, {
      artifact,
      person: "ana",
      operationId: "hidden",
      name: "hidden.md",
      declaredType: "text/plain",
      bytes: new TextEncoder().encode("hide me"),
    });
    if ("kind" in hidden) throw new Error("attach refused");
    await setFileConsidered(s.ports, {
      artifact,
      person: "ana",
      operationId: "hide",
      file: hidden.id,
      considered: false,
    });
    const selected = await attachFile(s.ports, {
      artifact,
      person: "ana",
      operationId: "selected",
      name: "image.png",
      declaredType: "image/png",
      bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    });
    if ("kind" in selected) throw new Error("attach refused");
    expect(
      (
        await s.call("POST", `${shape}/reactions`, "ana", {
          version: 1,
          reaction: "request-revision",
          selectionRevision: selected.selectionRevision,
        })
      ).status,
    ).toBe(201);
    const initial = payloadOf(s, 1) as unknown as {
      input: { generationFiles: unknown[]; history: { files: string[] }[] };
      versions: unknown[];
    };
    expect(initial.input.generationFiles).toMatchObject([
      { id: selected.id, name: "image.png" },
    ]);
    expect(initial.input.history[0]?.files).not.toContain(
      "/run/versions/r1-shape-1/notes/hidden.md",
    );
    expect(initial.input.history[0]?.files).toContain(
      "/run/versions/r1-shape-1/preview.htm",
    );
    await setFileConsidered(s.ports, {
      artifact,
      person: "ana",
      operationId: "switch",
      file: selected.id,
      considered: false,
    });
    await setFileConsidered(s.ports, {
      artifact,
      person: "ana",
      operationId: "unhide",
      file: hidden.id,
      considered: true,
    });
    await s.endItem(s.work()[1]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": "invalid" },
    });
    const retry = payloadOf(s, 2) as unknown as typeof initial;
    expect(retry.input.generationFiles).toEqual(initial.input.generationFiles);
    expect(retry.input.history[0]?.files).toEqual(
      initial.input.history[0]?.files,
    );
    expect(retry.versions).toEqual(initial.versions);
    await s.endItem(s.work()[2]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": shapedFields() },
    });
    const current = (await s.call("GET", shape, "ana")).body.current as {
      generationFiles: unknown[];
    };
    expect(current.generationFiles).toMatchObject([
      { id: selected.id, name: "image.png" },
    ]);
    expect(JSON.stringify(current)).not.toContain("sha256:");
  });

  test("records an empty generation selection on a no-start-skill version", async () => {
    const { s, shape } = await withText(null);
    const step = (
      await s.call("GET", shape.replace("/shape", "/describe"), "ana")
    ).body;
    expect(
      (step.history as { generationFiles: unknown }[])[0]?.generationFiles,
    ).toEqual([]);
  });

  test("a step's code selection reaches its start and revision rounds", async () => {
    const s = studio();
    s.workspace.files.flows = [
      {
        file: "idea.yaml",
        content: {
          parsed: {
            ...ideaYaml,
            steps: ideaYaml.steps.map((step) =>
              step.id === "shape"
                ? { ...step, code: { read: true, services: ["web"] } }
                : step,
            ),
          },
        },
      },
    ];
    await s.signIn("ana");
    const { flowRun } = await ideaAtShape(s);
    const shape = `/flow-runs/${flowRun}/steps/shape`;
    expect(payloadOf(s, 0)).toMatchObject({
      readCode: { services: ["web"] },
      input: { repositories: "/run/input/repositories.json" },
    });
    await revise(s, shape);
    expect(payloadOf(s, 1)).toMatchObject({ readCode: { services: ["web"] } });
    await s.endItem(s.work()[1]?.event.id as string, {
      kind: "completed",
      files: { "fields.json": "not JSON" },
    });
    expect(payloadOf(s, 2)).toMatchObject({ readCode: { services: ["web"] } });
  });

  test("names the output folder, and each version lists its files where the Runner lays them out", async () => {
    const { s, shape } = await withText(null);
    const first = payloadOf(s, 0).input;
    expect(first.output).toBe("/run/output/files");
    expect(first.history).toEqual([]);
    expect(first.finishedSteps.map((f) => [f.step, f.files])).toEqual([
      ["describe", ["/run/versions/r1-describe-2/fields.json"]],
    ]);
    await revise(s, shape);
    const second = payloadOf(s, 1).input;
    expect(second.history.map((h) => h.files)).toEqual([
      [
        "/run/versions/r1-shape-1/fields.json",
        "/run/versions/r1-shape-1/notes/idea.md",
      ],
    ]);
  });
});
