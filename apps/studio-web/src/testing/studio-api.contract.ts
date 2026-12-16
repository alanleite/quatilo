// The StudioApi contract (specs/008-studio-web/research.md R5): what the page
// relies on, on the workspace of ./workspace.ts with the accounts `ana`
// (product) and `bea` (engineering). Run on the fake and on the HTTP adapter
// against a real Studio.
import { expect, test } from "bun:test";
import {
  type ApiRefusal,
  type ArtifactEvent,
  type ArtifactSummary,
  isApiRefusal,
  type ListQuery,
  type UpdateEvent,
} from "../domain/api.ts";
import type { StudioApi } from "../ports.ts";
import { password } from "./workspace.ts";

const ok = <T>(value: T | ApiRefusal): T => {
  if (isApiRefusal(value))
    throw new Error(`refused: ${value.code} ${value.message}`);
  return value;
};

const refused = (value: unknown): ApiRefusal => {
  if (!isApiRefusal(value))
    throw new Error(`expected a refusal, got ${JSON.stringify(value)}`);
  return value;
};

export const previewFile = {
  path: "screens/review note.html",
  text: "<main><h1>Review the checkout 🖼</h1></main>",
};

export function studioApiContract(
  create: () => Promise<StudioApi>,
  preparePreview: (flowRun: string) => Promise<void>,
) {
  const signIn = async (api: StudioApi, username: string) =>
    ok(await api.signIn(username, password)).token;

  const startForm = async (api: StudioApi, token: string) =>
    ok(await api.startFlowRun(token, "form", null));

  test("resolution requires authentication and an existing artifact", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const absent = "00000000-0000-4000-8000-000000000099";
    expect(
      refused(
        await api.resolveExecutionRun("invalid", absent, absent, "checked"),
      ).code,
    ).toBe("unauthenticated");
    expect(
      refused(await api.resolveExecutionRun(token, absent, absent, "checked"))
        .code,
    ).toBe("not-found");
  });

  /** Every page of a versioned list, one artifact per page, with the ids repeated if any. */
  const everyPage = async (
    api: StudioApi,
    token: string,
    query: ListQuery,
  ): Promise<readonly ArtifactSummary[]> => {
    const seen: ArtifactSummary[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 1000; page++) {
      const answer = ok(
        await api.artifactList(token, {
          ...query,
          limit: 1,
          ...(cursor === undefined ? {} : { cursor }),
        }),
      );
      expect(answer.artifacts.length).toBeLessThanOrEqual(1);
      seen.push(...answer.artifacts);
      if (answer.nextCursor === null) return seen;
      cursor = answer.nextCursor;
    }
    throw new Error("the list did not end");
  };

  test("the versioned list pages without repeats and selects by archive state and flow (specs/053-studio-list-queries)", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const started = [
      ok(await api.startFlowRun(token, "pair", null)),
      ok(await api.startFlowRun(token, "pair", null)),
      ok(await api.startFlowRun(token, "pair", null)),
    ];
    const archived = started[2]?.artifact as string;
    ok(await api.archiveArtifact(token, archived));
    const ids = (list: readonly ArtifactSummary[]) => list.map((a) => a.id);
    const active = await everyPage(api, token, { flow: "pair" });
    expect(new Set(ids(active)).size).toBe(active.length);
    expect(ids(active)).toEqual(
      expect.arrayContaining([started[0]?.artifact, started[1]?.artifact]),
    );
    expect(ids(active)).not.toContain(archived);
    expect(active.every((a) => a.flowRun?.flow.id === "pair")).toBe(true);
    const onlyArchived = await everyPage(api, token, {
      flow: "pair",
      archive: "archived",
    });
    expect(ids(onlyArchived)).toContain(archived);
    expect(ids(onlyArchived)).not.toContain(started[0]?.artifact);
    const all = ids(
      await everyPage(api, token, { flow: "pair", archive: "all" }),
    );
    expect(all).toEqual(expect.arrayContaining(started.map((s) => s.artifact)));
    const summary = active.find((a) => a.id === started[0]?.artifact);
    expect(summary).toMatchObject({
      createdBy: "ana",
      archived: false,
      archivedAt: null,
      archivedBy: null,
      flowRun: {
        id: started[0]?.flowRun,
        flow: { id: "pair", name: "Pair", version: 1 },
        state: "running",
        step: { id: "agree", name: "Agree", state: "open", version: 1 },
      },
    });
    expect(typeof summary?.updatedAt).toBe("string");
    expect(
      ok(
        await api.artifactList(token, { archive: "archived", flow: "pair" }),
      ).artifacts.find((a) => a.id === archived),
    ).toMatchObject({ archived: true, archivedBy: "ana" });
    expect(
      ids(await everyPage(api, token, { flow: "pair", step: "agree" })),
    ).toEqual(expect.arrayContaining([started[0]?.artifact]));
  });

  test("the versioned list follows an artifact's latest flow run, and a step only while that run is at it", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact, flowRun } = ok(await api.startFlowRun(ana, "pair", null));
    ok(await api.react(ana, flowRun, "agree", 1, "approve", 0));
    ok(await api.react(bea, flowRun, "agree", 1, "approve", 0));
    const ids = async (query: ListQuery) =>
      (await everyPage(api, ana, query)).map((a) => a.id);
    expect(await ids({ flow: "pair" })).toContain(artifact);
    expect(await ids({ flow: "pair", step: "agree" })).not.toContain(artifact);
    ok(await api.startFlowRun(ana, "follow", artifact));
    expect(await ids({ flow: "pair" })).not.toContain(artifact);
    expect(await ids({ flow: "follow", step: "next" })).toContain(artifact);
  });

  test("the versioned list refuses a step without a flow and a bad cursor, and an unknown flow is empty", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    expect(refused(await api.artifactList(token, { step: "agree" })).code).toBe(
      "invalid-request",
    );
    expect(
      refused(await api.artifactList(token, { cursor: "not-a-cursor" })).code,
    ).toBe("invalid-request");
    ok(await api.startFlowRun(token, "form", null));
    ok(await api.startFlowRun(token, "form", null));
    const first = ok(await api.artifactList(token, { flow: "form", limit: 1 }));
    expect(first.nextCursor).not.toBeNull();
    expect(
      refused(
        await api.artifactList(token, {
          flow: "pair",
          limit: 1,
          cursor: first.nextCursor as string,
        }),
      ).code,
    ).toBe("invalid-request");
    expect(
      ok(
        await api.artifactList(token, { flow: "form", executionStopped: true }),
      ).artifacts,
    ).toEqual([]);
    expect(ok(await api.artifactList(token, { flow: "no-such-flow" }))).toEqual(
      { artifacts: [], nextCursor: null },
    );
    expect(refused(await api.artifactList("invalid", {})).code).toBe(
      "unauthenticated",
    );
  });

  test("needs me lists the work a person still has to react to, and changed since selects by update", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact, flowRun } = ok(await api.startFlowRun(ana, "pair", null));
    const waiting = async (token: string) =>
      (await everyPage(api, token, { flow: "pair", needsMe: true })).map(
        (a) => a.id,
      );
    expect(await waiting(ana)).toContain(artifact);
    expect(await waiting(bea)).toContain(artifact);
    ok(await api.react(ana, flowRun, "agree", 1, "approve", 0));
    expect(await waiting(ana)).not.toContain(artifact);
    expect(await waiting(bea)).toContain(artifact);
    const since = async (instant: string) =>
      (await everyPage(api, ana, { flow: "pair", updatedSince: instant })).map(
        (a) => a.id,
      );
    expect(await since("1970-01-01T00:00:00Z")).toContain(artifact);
    expect(await since("2999-01-01T00:00:00Z")).not.toContain(artifact);
  });

  test("the collection stream is ready, then signals a change to any artifact", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const abort = new AbortController();
    const seen: (UpdateEvent | string)[] = [];
    const reading = (async () => {
      for await (const event of api.listUpdates(token, abort.signal)) {
        seen.push(isApiRefusal(event) ? event.code : event);
        if (event === "open") await startForm(api, token);
        if (event === "changed") break;
      }
    })();
    const timeout = new Promise((done) => setTimeout(done, 8000));
    await Promise.race([reading, timeout]);
    abort.abort();
    expect(seen[0]).toBe("open");
    expect(seen).toContain("changed");
    const refusedStream: unknown[] = [];
    for await (const event of api.listUpdates(
      "not-a-token",
      new AbortController().signal,
    ))
      refusedStream.push(isApiRefusal(event) ? event.code : event);
    expect(refusedStream).toEqual(["unauthenticated"]);
  }, 10_000);

  test("a version file that does not exist is not found, and needs a session", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { flowRun } = await startForm(api, token);
    expect(
      refused(
        await api.downloadVersionFile(token, flowRun, "ask", 1, "missing.md"),
      ).code,
    ).toBe("not-found");
    expect(
      refused(
        await api.downloadVersionFile(
          "invalid",
          flowRun,
          "ask",
          1,
          "missing.md",
        ),
      ).code,
    ).toBe("unauthenticated");
  });

  test("launch decisions require authentication and an existing launch", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const absent = "00000000-0000-4000-8000-000000000099";
    expect(
      refused(
        await api.decideLaunch(
          "invalid",
          absent,
          absent,
          absent,
          "disable",
          "",
        ),
      ).code,
    ).toBe("unauthenticated");
    expect(
      refused(
        await api.decideLaunch(token, absent, absent, absent, "disable", ""),
      ).code,
    ).toBe("not-found");
  });

  test("library upload, download and selection use the authenticated API", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { artifact, flowRun } = await startForm(api, token);
    expect(
      ok(await api.step(token, flowRun, "ask")).current?.generationFiles,
    ).toEqual([]);
    const operation = crypto.randomUUID();
    const file = new File(["reference"], "reference.txt", {
      type: "text/plain",
    });
    const upload = ok(await api.attachFile(token, artifact, file, operation));
    expect(ok(await api.attachFile(token, artifact, file, operation))).toEqual(
      upload,
    );
    expect(upload.considered).toBe(true);
    expect(
      ok(await api.step(token, flowRun, "ask")).current?.generationFiles,
    ).toEqual([]);
    const library = ok(await api.library(token, artifact));
    expect(library.history).toHaveLength(1);
    expect(library.files).toMatchObject([
      { id: upload.id, name: "reference.txt" },
    ]);
    expect(JSON.stringify(library)).not.toContain("sha256:");
    expect(
      await ok(await api.downloadFile(token, artifact, upload.id)).text(),
    ).toBe("reference");
    expect(
      ok(
        await api.considerFile(
          token,
          artifact,
          upload.id,
          false,
          crypto.randomUUID(),
        ),
      ).considered,
    ).toBe(false);
    expect(refused(await api.library("invalid", artifact)).code).toBe(
      "unauthenticated",
    );
  });

  test("library validates bytes and replays refused operations", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { artifact } = await startForm(api, token);
    const operation = crypto.randomUUID();
    const invalid = new File(["{"], "invalid.json", {
      type: "application/json",
    });
    expect(
      refused(await api.attachFile(token, artifact, invalid, operation)).code,
    ).toBe("unsupported-file");
    expect(
      refused(await api.attachFile(token, artifact, invalid, operation)).code,
    ).toBe("unsupported-file");
    expect(
      refused(
        await api.attachFile(
          token,
          artifact,
          new File(["{}"], "invalid.json", { type: "application/json" }),
          operation,
        ),
      ).code,
    ).toBe("operation-conflict");
    const png = new File(
      [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
      "image.png",
      { type: "text/plain" },
    );
    ok(await api.attachFile(token, artifact, png, crypto.randomUUID()));
    expect(ok(await api.library(token, artifact)).files[0]?.mediaType).toBe(
      "image/png",
    );
  });

  test("concurrent attachments cannot exceed the considered-file limit", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact } = await startForm(api, ana);
    const answers = await Promise.all(
      Array.from({ length: 21 }, (_, index) =>
        api.attachFile(
          index % 2 === 0 ? ana : bea,
          artifact,
          new File([`reference-${index}`], `reference-${index}.txt`, {
            type: "text/plain",
          }),
          crypto.randomUUID(),
        ),
      ),
    );
    expect(answers.filter((answer) => !isApiRefusal(answer))).toHaveLength(20);
    expect(answers.filter(isApiRefusal)).toHaveLength(1);
    const library = ok(await api.library(ana, artifact));
    expect(library.files.filter((file) => file.considered)).toHaveLength(20);
    expect(library.selectionRevision).toBe(20);
  });

  test("concurrent identical content creates one file but two history entries", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact } = await startForm(api, ana);
    const [first, second] = await Promise.all([
      api.attachFile(
        ana,
        artifact,
        new File(["same"], "first.txt", { type: "text/plain" }),
        crypto.randomUUID(),
      ),
      api.attachFile(
        bea,
        artifact,
        new File(["same"], "second.txt", { type: "text/plain" }),
        crypto.randomUUID(),
      ),
    ]);
    expect(ok(first).id).toBe(ok(second).id);
    const library = ok(await api.library(ana, artifact));
    expect(library.files).toHaveLength(1);
    expect(["first.txt", "second.txt"]).toContain(library.files[0]?.name);
    expect(library.history).toHaveLength(2);
    expect(library.selectionRevision).toBe(1);
  });

  test("a selection change racing the final approval follows one serial order", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact, flowRun } = ok(await api.startFlowRun(ana, "pair", null));
    const attached = ok(
      await api.attachFile(
        ana,
        artifact,
        new File(["reference"], "reference.txt", { type: "text/plain" }),
        crypto.randomUUID(),
      ),
    );
    expect(
      ok(
        await api.react(
          ana,
          flowRun,
          "agree",
          1,
          "approve",
          attached.selectionRevision,
        ),
      ).state,
    ).toBe("open");
    const [reaction, change] = await Promise.all([
      api.react(
        bea,
        flowRun,
        "agree",
        1,
        "approve",
        attached.selectionRevision,
      ),
      api.considerFile(ana, artifact, attached.id, false, crypto.randomUUID()),
    ]);
    expect(ok(change).selectionRevision).toBe(2);
    const step = ok(await api.step(ana, flowRun, "agree"));
    if (isApiRefusal(reaction)) {
      expect(reaction.code).toBe("stale-selection");
      expect(step.step.state).toBe("open");
      expect(step.rule.counted).toEqual([]);
    } else {
      expect(reaction.state).toBe("finished");
      expect(step.step.state).toBe("finished");
      expect(step.consideredFiles).toMatchObject([
        { id: attached.id, name: "reference.txt" },
      ]);
    }
  });

  test("restoring an earlier selection does not revive an earlier approval", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact, flowRun } = ok(await api.startFlowRun(ana, "pair", null));
    const attached = ok(
      await api.attachFile(
        ana,
        artifact,
        new File(["reference"], "reference.txt", { type: "text/plain" }),
        crypto.randomUUID(),
      ),
    );
    expect(
      ok(await api.react(ana, flowRun, "agree", 1, "approve", 1)).state,
    ).toBe("open");
    expect(
      ok(
        await api.considerFile(
          ana,
          artifact,
          attached.id,
          false,
          crypto.randomUUID(),
        ),
      ).selectionRevision,
    ).toBe(2);
    expect(
      ok(
        await api.considerFile(
          ana,
          artifact,
          attached.id,
          true,
          crypto.randomUUID(),
        ),
      ).selectionRevision,
    ).toBe(3);
    expect(
      ok(await api.react(bea, flowRun, "agree", 1, "approve", 3)).state,
    ).toBe("open");
    expect(
      ok(await api.react(ana, flowRun, "agree", 1, "approve", 3)).state,
    ).toBe("finished");
  });

  test("archived libraries remain readable but cannot change", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { artifact } = await startForm(api, token);
    const file = new File(["reference"], "reference.txt", {
      type: "text/plain",
    });
    const attached = ok(
      await api.attachFile(token, artifact, file, crypto.randomUUID()),
    );
    ok(await api.archiveArtifact(token, artifact));
    expect(ok(await api.library(token, artifact)).files).toHaveLength(1);
    expect(
      await ok(await api.downloadFile(token, artifact, attached.id)).text(),
    ).toBe("reference");
    expect(
      refused(
        await api.considerFile(
          token,
          artifact,
          attached.id,
          false,
          crypto.randomUUID(),
        ),
      ).code,
    ).toBe("artifact-archived");
    expect(
      refused(await api.attachFile(token, artifact, file, crypto.randomUUID()))
        .code,
    ).toBe("artifact-archived");
    ok(await api.unarchiveArtifact(token, artifact));
    expect(
      ok(
        await api.considerFile(
          token,
          artifact,
          attached.id,
          false,
          crypto.randomUUID(),
        ),
      ).considered,
    ).toBe(false);
  });

  test("version-file reads require authentication and an existing exact version and path", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { flowRun } = await startForm(api, token);
    expect(
      refused(await api.versionFile("bad-token", flowRun, "ask", 1, "spec.md"))
        .code,
    ).toBe("unauthenticated");
    for (const [step, version, path] of [
      ["ask", 1, "spec.md"],
      ["ask", 2, "spec.md"],
      ["missing", 1, "spec.md"],
      ["ask", 1, "../spec.md"],
    ] as const) {
      expect(
        refused(await api.versionFile(token, flowRun, step, version, path))
          .code,
      ).toBe("not-found");
    }
  });

  test("version files require a session and comments round-trip with optional anchors", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { flowRun } = await startForm(api, token);
    await preparePreview(flowRun);
    expect(
      ok(await api.versionFile(token, flowRun, "ask", 1, previewFile.path)),
    ).toBe(previewFile.text);
    expect(
      await ok(
        await api.downloadVersionFile(
          token,
          flowRun,
          "ask",
          1,
          previewFile.path,
        ),
      ).text(),
    ).toBe(previewFile.text);
    expect(
      refused(
        await api.versionFile("bad-token", flowRun, "ask", 1, previewFile.path),
      ).code,
    ).toBe("unauthenticated");
    expect(
      refused(await api.versionFile(token, flowRun, "ask", 2, previewFile.path))
        .code,
    ).toBe("not-found");
    const anchor = {
      file: previewFile.path,
      data: { x: 0.25, y: 0.5, note: "🖼" },
    };
    const marked = ok(
      await api.comment(token, flowRun, "ask", 1, "topic", "A point", anchor),
    );
    const plain = ok(
      await api.comment(token, flowRun, "ask", 1, "topic", "General note"),
    );
    expect(
      refused(
        await api.comment(token, flowRun, "ask", 1, "topic", "Wrong file", {
          ...anchor,
          file: "missing.html",
        }),
      ).code,
    ).toBe("not-found");
    const comments = ok(await api.step(token, flowRun, "ask")).current
      ?.comments;
    expect(comments).toMatchObject([
      { id: marked.id, text: "A point", anchor },
      { id: plain.id, text: "General note" },
    ]);
    expect(comments?.[1]).not.toHaveProperty("anchor");
  });

  test("artifact history and resumed event stream share the same ordered facts", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { artifact, flowRun } = await startForm(api, token);
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 5000);
    const events = [];
    try {
      for await (const event of api.artifactEventStream(
        token,
        artifact,
        "0",
        abort.signal,
      )) {
        if (isApiRefusal(event)) throw new Error(event.message);
        events.push(event);
        if (event.type === "version.recorded") break;
      }
    } finally {
      clearTimeout(timeout);
      abort.abort();
    }
    expect(events.map((event) => event.type)).toEqual([
      "flow-run.started",
      "version.recorded",
    ]);
    const history = ok(await api.artifactEvents(token, artifact));
    expect(history.events.slice(0, 2)).toEqual(events);
    expect(refused(await api.artifactEvents("bad-token", artifact)).code).toBe(
      "unauthenticated",
    );
    ok(await api.saveInput(token, flowRun, "ask", "topic", 1, "private input"));
    ok(await api.react(token, flowRun, "ask", 1, "request-revision"));
    const resumed = new AbortController();
    const stop = setTimeout(() => resumed.abort(), 5000);
    const next = [];
    try {
      for await (const event of api.artifactEventStream(
        token,
        artifact,
        history.position,
        resumed.signal,
      )) {
        if (isApiRefusal(event)) throw new Error(event.message);
        next.push(event);
        if (event.type === "version.revision-requested") break;
      }
    } finally {
      clearTimeout(stop);
      resumed.abort();
    }
    expect(next[0]?.type).toBe("version.revision-requested");
    expect(JSON.stringify(next)).not.toContain("private input");
  });

  test("signing in gives a token for the username; a wrong password is unauthenticated", async () => {
    const api = await create();
    const session = ok(await api.signIn("ana", password));
    expect(session.username).toBe("ana");
    expect(session.token.length).toBeGreaterThan(10);
    expect(Number.isNaN(Date.parse(session.expiresAt))).toBe(false);
    const wrong = refused(await api.signIn("ana", "not-the-password"));
    expect([wrong.status, wrong.code]).toEqual([401, "unauthenticated"]);
  });

  test("an unknown token is unauthenticated", async () => {
    const api = await create();
    const answer = refused(await api.artifacts("not-a-token"));
    expect([answer.status, answer.code]).toEqual([401, "unauthenticated"]);
  });

  test("signing out ends only the presented token", async () => {
    const api = await create();
    const first = await signIn(api, "ana");
    const second = await signIn(api, "ana");
    expect(await api.signOut(first)).toBeNull();
    expect(refused(await api.flows(first)).code).toBe("unauthenticated");
    expect(isApiRefusal(await api.flows(second))).toBe(false);
    expect(refused(await api.signOut(first)).code).toBe("unauthenticated");
  });

  test("signing out ends both already open streams", async () => {
    for (const kind of ["updates", "events"] as const) {
      const api = await create();
      const token = await signIn(api, "ana");
      const { artifact } = await startForm(api, token);
      const controller = new AbortController();
      const stream =
        kind === "updates"
          ? api.updates(token, artifact, controller.signal)
          : api.artifactEventStream(
              token,
              artifact,
              "9000000000000000",
              controller.signal,
            );
      const reader = stream[Symbol.asyncIterator]();
      try {
        if (kind === "updates") {
          expect((await reader.next()).value).toBe("open");
        }
        const pending = reader.next();
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(await api.signOut(token)).toBeNull();
        let result = await pending;
        while (!result.done) {
          expect(result.value).toBe("alive");
          result = await Promise.race([
            reader.next(),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error("stream did not close")), 5000),
            ),
          ]);
        }
        expect(result.done).toBe(true);
      } finally {
        controller.abort();
      }
    }
  }, 15_000);

  test("the flows and the catalog are the workspace's", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const flows = ok(await api.flows(token));
    expect(flows.flows.map((f) => f.id).toSorted()).toEqual([
      "brief",
      "follow",
      "form",
      "note",
      "pair",
      "pair-input",
    ]);
    expect(flows.flows.map((f) => [f.id, f.requires])).toEqual([
      ["brief", []],
      ["follow", ["pair"]],
      ["form", []],
      ["note", []],
      ["pair", []],
      ["pair-input", []],
    ]);
    expect(flows.refused).toEqual([]);
    const form = flows.flows.find((f) => f.id === "form");
    expect(form?.steps.map((s) => s.id)).toEqual(["ask", "confirm"]);
    expect(form?.steps[0]?.fields.map((f) => [f.name, f.component])).toEqual([
      ["topic", "textarea"],
      ["count", "number"],
    ]);
    const catalog = ok(await api.catalog(token));
    expect(Object.keys(catalog.components).toSorted()).toEqual([
      "number",
      "text",
      "textarea",
    ]);
  });

  test("starting a flow makes an artifact whose first step is open", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const started = await startForm(api, token);
    const listed = ok(await api.artifacts(token));
    expect(listed.map((a) => a.id)).toContain(started.artifact);
    const artifact = ok(await api.artifact(token, started.artifact));
    expect(artifact.createdBy).toBe("ana");
    expect(artifact.flowRuns).toHaveLength(1);
    const [run] = artifact.flowRuns;
    expect(run?.id).toBe(started.flowRun);
    expect(run?.state).toBe("running");
    expect(run?.flow.id).toBe("form");
    expect(run?.steps.map((s) => [s.id, s.state, s.version])).toEqual([
      ["ask", "open", 1],
      ["confirm", "waiting", null],
    ]);
  });

  test("a step names its declared fields and skills, and offers no reaction before a required input", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { flowRun } = await startForm(api, token);
    const step = ok(await api.step(token, flowRun, "ask"));
    expect(step.step).toMatchObject({
      id: "ask",
      state: "open",
      fields: ["topic", "count"],
      skills: { revision: "revise-ask" },
    });
    expect(step.current?.number).toBe(1);
    expect(step.current?.ran).toBeNull();
    expect(
      step.current?.fields.map((f) => [f.name, f.readOnly, f.input]),
    ).toEqual([
      ["topic", false, null],
      ["count", false, null],
    ]);
    expect(step.actions).toEqual(["save-input", "comment"]);
    expect(step.round).toBeNull();
    expect(step.rule).toMatchObject({ minPeople: 1, met: false });
  });

  test("a saved input is read back only by its author, and opens the reactions", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { flowRun } = await startForm(api, ana);
    expect(
      ok(await api.saveInput(ana, flowRun, "ask", "topic", 1, "Checkout")),
    ).toBeNull();
    ok(await api.saveInput(ana, flowRun, "ask", "count", 1, 3));
    const mine = ok(await api.step(ana, flowRun, "ask"));
    expect(mine.current?.fields.map((f) => f.input)).toEqual(["Checkout", 3]);
    expect(mine.actions).toEqual(["save-input", "comment", "request-revision"]);
    const theirs = ok(await api.step(bea, flowRun, "ask"));
    expect(theirs.current?.fields.map((f) => f.input)).toEqual([null, null]);
  });

  test("a skill-free step offers approve once the required input is saved, and approving with it finishes the step (specs/038-studio-form-continue)", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const { flowRun } = ok(await api.startFlowRun(ana, "note", null));
    const empty = ok(await api.step(ana, flowRun, "write"));
    expect(empty.step.skills).toEqual({});
    expect(empty.current?.fields.map((f) => [f.name, f.readOnly])).toEqual([
      ["idea", false],
    ]);
    expect(empty.actions).toEqual(["save-input", "comment"]);
    expect(
      refused(await api.react(ana, flowRun, "write", 1, "approve")).code,
    ).toBe("required-input");
    ok(
      await api.saveInput(ana, flowRun, "write", "idea", 1, "Sell gift cards"),
    );
    const filled = ok(await api.step(ana, flowRun, "write"));
    expect(filled.actions).toEqual(["save-input", "comment", "approve"]);
    expect(
      refused(await api.react(ana, flowRun, "write", 1, "request-revision"))
        .code,
    ).toBe("no-revision-skill");
    expect(ok(await api.react(ana, flowRun, "write", 1, "approve"))).toEqual({
      state: "finished",
    });
    const done = ok(await api.step(ana, flowRun, "write"));
    expect(done.step.state).toBe("finished");
    expect(done.content?.approvals).toEqual([
      expect.objectContaining({
        person: "ana",
        snapshot: { idea: "Sell gift cards" },
      }),
    ]);
  });

  test("writes on a version that is not current, and invalid values, are refused", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { flowRun } = await startForm(api, token);
    const stale = refused(
      await api.saveInput(token, flowRun, "ask", "topic", 2, "Late"),
    );
    expect([stale.status, stale.code]).toEqual([409, "stale-version"]);
    const text = refused(
      await api.saveInput(token, flowRun, "ask", "count", 1, "three"),
    );
    expect([text.status, text.code]).toEqual([409, "invalid-value"]);
    const early = refused(
      await api.react(token, flowRun, "ask", 1, "request-revision"),
    );
    expect(early.code).toBe("required-input");
    expect(
      refused(await api.react(token, flowRun, "ask", 1, "approve")).code,
    ).toBe("inputs-require-review");
  });

  test("a comment is listed with its author", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { flowRun } = await startForm(api, token);
    const { id } = ok(
      await api.comment(token, flowRun, "ask", 1, "topic", "Which page?"),
    );
    const step = ok(await api.step(token, flowRun, "ask"));
    expect(step.current?.comments).toEqual([
      {
        id,
        field: "topic",
        person: "ana",
        text: "Which page?",
        at: expect.any(String),
      },
    ]);
  });

  test("sending answers starts a revision; retry needs a failed round", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { flowRun } = await startForm(api, token);
    ok(await api.saveInput(token, flowRun, "ask", "topic", 1, "Checkout"));
    const revision = ok(
      await api.react(token, flowRun, "ask", 1, "request-revision"),
    );
    expect(revision.state).toBe("writing");
    const retry = refused(await api.retry(token, flowRun, "ask"));
    expect(retry.code).toBe("round-not-failed");
  });

  /**
   * A brief whose draft ana filled and approved: the draft is finished and
   * the review open, so the run still goes and no execution can hold the
   * artifact (specs/110-reopen-step).
   */
  /** The artifact's activity from the start, followed until `until` holds for an event: Studio records it after the write answers. */
  const activityUntil = async (
    api: StudioApi,
    token: string,
    artifact: string,
    until: (event: ArtifactEvent) => boolean,
  ): Promise<readonly ArtifactEvent[]> => {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 5000);
    const events: ArtifactEvent[] = [];
    try {
      for await (const event of api.artifactEventStream(
        token,
        artifact,
        "0",
        abort.signal,
      )) {
        if (isApiRefusal(event)) throw new Error(event.message);
        events.push(event);
        if (until(event)) break;
      }
    } finally {
      clearTimeout(timeout);
      abort.abort();
    }
    return events;
  };

  const draftedBrief = async (api: StudioApi, token: string) => {
    const started = ok(await api.startFlowRun(token, "brief", null));
    ok(
      await api.saveInput(
        token,
        started.flowRun,
        "draft",
        "goal",
        1,
        "Sell gift cards",
      ),
    );
    expect(
      ok(await api.react(token, started.flowRun, "draft", 1, "approve")),
    ).toEqual({ state: "finished" });
    return started;
  };

  test("a finished step says who may reopen it, and a reopening is refused without a role, a reason or a finished step (specs/110-reopen-step)", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact, flowRun } = await draftedBrief(api, ana);
    const mine = ok(await api.step(ana, flowRun, "draft"));
    expect(mine.reopen).toMatchObject({
      canReopen: false,
      reason: { code: "role-required" },
    });
    expect(mine.actions).not.toContain("reopen");
    const read = ok(await api.artifact(ana, artifact));
    expect(read.flowRuns[0]).toMatchObject({
      state: "running",
      reopened: null,
      supersededBy: null,
    });
    expect(read.flowRuns[0]?.steps[0]?.reopen).toMatchObject({
      canReopen: false,
      reason: { code: "role-required" },
    });
    expect(read.flowRuns[0]?.steps[1]?.reopen).toBeUndefined();
    const theirs = ok(await api.step(bea, flowRun, "draft"));
    expect(theirs.reopen).toEqual({ canReopen: true });
    expect(theirs.actions).toContain("reopen");
    expect(ok(await api.step(bea, flowRun, "review")).reopen).toBeUndefined();
    const role = refused(
      await api.reopenStep(ana, flowRun, "draft", "The goal changed."),
    );
    expect([role.status, role.code]).toEqual([403, "role-required"]);
    expect(
      refused(await api.reopenStep(bea, flowRun, "draft", "  ")).status,
    ).toBe(400);
    expect(
      refused(await api.reopenStep(bea, flowRun, "draft", "a".repeat(10_001)))
        .status,
    ).toBe(400);
    expect(
      refused(await api.reopenStep("no-such-token", flowRun, "draft", "Why"))
        .code,
    ).toBe("unauthenticated");
    expect(
      refused(await api.reopenStep(bea, flowRun, "nothing", "Why")).code,
    ).toBe("not-found");
    const open = refused(
      await api.reopenStep(bea, flowRun, "review", "Too early"),
    );
    expect([open.status, open.code]).toEqual([409, "step-not-finished"]);
  });

  test("reopening supersedes the run and starts a new one from the step, with the next version (specs/110-reopen-step)", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact, flowRun } = await draftedBrief(api, ana);
    const reason = "The goal misses the corporate buyers.";
    const answer = ok(await api.reopenStep(bea, flowRun, "draft", reason));
    expect(answer.artifact).toBe(artifact);
    expect(answer.flowRun).not.toBe(flowRun);
    const read = ok(await api.artifact(bea, artifact));
    const old = read.flowRuns.find((r) => r.id === flowRun);
    const fresh = read.flowRuns.find((r) => r.id === answer.flowRun);
    expect(old).toMatchObject({
      ordinal: 1,
      state: "superseded",
      supersededBy: answer.flowRun,
    });
    expect(old?.steps.map((s) => s.reopen)).toEqual([undefined, undefined]);
    expect(fresh).toMatchObject({
      ordinal: 2,
      state: "running",
      startedBy: "bea",
      supersededBy: null,
      reopened: {
        flowRun,
        step: "draft",
        reason,
        by: "bea",
        at: expect.any(String),
      },
    });
    expect(fresh?.steps.map((s) => [s.id, s.state])).toEqual([
      ["draft", "open"],
      ["review", "waiting"],
    ]);
    expect(fresh?.steps[0]?.version).toBe(2);
    const next = ok(await api.step(bea, answer.flowRun, "draft"));
    expect(next.current?.number).toBe(2);
    expect(next.history.map((h) => h.number)).toContain(1);
    expect(next.reopen).toBeUndefined();
    const before = ok(await api.step(bea, flowRun, "draft"));
    expect(before.step.state).toBe("finished");
    expect(before.reopen).toBeUndefined();
    expect(before.actions).toEqual([]);
    expect(ok(await api.step(bea, flowRun, "review")).actions).toEqual([]);
    for (const late of [
      await api.comment(bea, flowRun, "review", 1, "verdict", "Too late"),
      await api.saveInput(bea, flowRun, "review", "verdict", 1, "Go"),
    ])
      expect([refused(late).status, refused(late).code]).toEqual([
        409,
        "flow-run-superseded",
      ]);
    expect(
      refused(await api.reopenStep(bea, flowRun, "draft", "Once more")).code,
    ).toBe("flow-run-not-newest");
    const events = await activityUntil(
      api,
      bea,
      artifact,
      (e) => e.type === "flow-run.started" && e.flowRun === answer.flowRun,
    );
    const reopened = events.find((e) => e.type === "step.reopened");
    expect(reopened).toMatchObject({
      flowRun,
      person: "bea",
      step: "draft",
      number: 1,
      newFlowRun: answer.flowRun,
    });
    expect(reopened?.reason).toBeUndefined();
    expect(events.filter((e) => e.type === "version.approval-lost")).toEqual([
      expect.objectContaining({
        flowRun,
        step: "draft",
        number: 1,
        reopenedStep: "draft",
        approvals: [expect.objectContaining({ person: "ana" })],
      }),
    ]);
    const types = events.map((e) => e.type);
    expect(
      types.indexOf("flow-run.started", types.indexOf("step.reopened")),
    ).toBeGreaterThan(types.indexOf("version.approval-lost"));
    ok(
      await api.saveInput(
        ana,
        answer.flowRun,
        "draft",
        "goal",
        2,
        "Sell gift cards to companies",
      ),
    );
    expect(
      ok(await api.react(ana, answer.flowRun, "draft", 2, "approve")),
    ).toEqual({ state: "finished" });
    const approved = (e: ArtifactEvent) =>
      e.type === "version.approved" && e.flowRun === answer.flowRun;
    expect(
      (await activityUntil(api, bea, artifact, approved)).filter(approved),
    ).toEqual([
      expect.objectContaining({ person: "ana", step: "draft", number: 2 }),
    ]);
    const review = ok(await api.step(bea, answer.flowRun, "review"));
    expect([review.step.state, review.current?.number]).toEqual(["open", 2]);
    expect(ok(await api.step(bea, answer.flowRun, "draft")).reopen).toEqual({
      canReopen: true,
    });
  });

  test("an archived artifact's step cannot be reopened (specs/110-reopen-step)", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact, flowRun } = await draftedBrief(api, ana);
    expect(await api.archiveArtifact(bea, artifact)).toBeNull();
    expect(ok(await api.step(bea, flowRun, "draft")).reopen).toMatchObject({
      canReopen: false,
      reason: { code: "artifact-archived" },
    });
    const archived = refused(
      await api.reopenStep(bea, flowRun, "draft", "After all"),
    );
    expect([archived.status, archived.code]).toEqual([
      409,
      "artifact-archived",
    ]);
  });

  test("an artifact without execution runs has none to run again (specs/036-rerun-execution)", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { artifact } = await startForm(api, token);
    expect(ok(await api.artifact(token, artifact)).executionRuns).toEqual([]);
    const absent = "00000000-0000-4000-8000-0000000000f9";
    expect(
      refused(
        await api.restartExecutionRun(
          token,
          artifact,
          absent,
          "from-scratch",
          "a note",
        ),
      ).code,
    ).toBe("not-found");
    expect(
      refused(
        await api.restartExecutionRun(
          "no-such-token",
          artifact,
          absent,
          "from-scratch",
          null,
        ),
      ).code,
    ).toBe("unauthenticated");
  });

  test("a submission starts a round and refuses later writes", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { flowRun, artifact } = await startForm(api, token);
    ok(await api.saveInput(token, flowRun, "ask", "topic", 1, "Checkout"));
    expect(
      ok(await api.react(token, flowRun, "ask", 1, "request-revision")),
    ).toEqual({
      state: "writing",
    });
    const done = ok(await api.step(token, flowRun, "ask"));
    expect(done.step.state).toBe("writing");
    expect(done.current?.reactions).toMatchObject([
      {
        person: "ana",
        reaction: "request-revision",
        snapshot: { topic: "Checkout" },
      },
    ]);
    expect(done.actions).toEqual([]);
    const next = ok(await api.step(token, flowRun, "confirm"));
    expect([next.step.state, next.current?.number]).toEqual([
      "waiting",
      undefined,
    ]);
    const late = refused(
      await api.comment(token, flowRun, "ask", 1, "topic", "Too late"),
    );
    expect(late.code).toBe("round-writing");
    const going = refused(await api.startFlowRun(token, "form", artifact));
    expect(going.code).toBe("flow-run-going");
  });

  test("an artifact says which flows can start, and starting agrees (specs/009-flow-requires)", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const onNew = refused(await api.startFlowRun(ana, "follow", null));
    expect([onNew.code, onNew.problems]).toEqual([
      "requirements-unmet",
      ["pair"],
    ]);
    const { artifact, flowRun } = ok(await api.startFlowRun(ana, "pair", null));
    const reasons = async (id: string) =>
      (ok(await api.artifact(ana, id)).startable ?? []).map((o) => [
        o.id,
        o.canStart,
        o.reason?.code ?? null,
        o.reason?.missing ?? null,
      ]);
    const going = ok(await api.artifact(ana, artifact));
    expect(going.flows).toEqual([
      { id: "pair", name: "Pair", finished: false },
    ]);
    expect(await reasons(artifact)).toEqual([
      ["brief", false, "flow-run-going", null],
      ["follow", false, "flow-run-going", null],
      ["form", false, "flow-run-going", null],
      ["note", false, "flow-run-going", null],
      ["pair", false, "flow-run-going", null],
      ["pair-input", false, "flow-run-going", null],
    ]);
    ok(await api.react(ana, flowRun, "agree", 1, "approve"));
    ok(await api.react(bea, flowRun, "agree", 1, "approve"));
    const listed = ok(await api.artifacts(ana)).find((a) => a.id === artifact);
    expect(listed?.flows).toEqual([
      { id: "pair", name: "Pair", finished: true },
    ]);
    expect(await reasons(artifact)).toEqual([
      ["brief", true, null, null],
      ["follow", true, null, null],
      ["form", true, null, null],
      ["note", true, null, null],
      ["pair", false, "flow-already-ran", null],
      ["pair-input", true, null, null],
    ]);
    expect(refused(await api.startFlowRun(ana, "pair", artifact)).code).toBe(
      "flow-already-ran",
    );
    ok(await api.startFlowRun(ana, "follow", artifact));
  });

  test("an archived artifact leaves the default list for the archived one, and comes back (specs/037-artifact-archive)", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { artifact } = ok(await api.startFlowRun(ana, "pair", null));
    expect(await api.archiveArtifact(ana, artifact)).toBeNull();
    expect(await api.unarchiveArtifact(ana, artifact)).toBeNull();
    const ids = async (archived: boolean) =>
      ok(await api.artifacts(ana, archived)).map((a) => a.id);
    expect(await api.archiveArtifact(bea, artifact)).toBeNull();
    expect(await ids(false)).not.toContain(artifact);
    expect(await ids(true)).toContain(artifact);
    const read = ok(await api.artifact(ana, artifact));
    expect([read.archived, read.archivedBy]).toEqual([true, "bea"]);
    expect(read.startable?.find((o) => o.id === "form")?.reason?.code).toBe(
      "artifact-archived",
    );
    expect(refused(await api.archiveArtifact(ana, artifact)).code).toBe(
      "artifact-archived",
    );
    expect(await api.unarchiveArtifact(ana, artifact)).toBeNull();
    expect(await ids(false)).toContain(artifact);
    expect(await ids(true)).not.toContain(artifact);
    expect(ok(await api.artifact(ana, artifact)).archived).toBe(false);
    expect(refused(await api.unarchiveArtifact(ana, artifact)).code).toBe(
      "artifact-not-archived",
    );
    const missing = "00000000-0000-4000-8000-00000000ffff";
    expect(refused(await api.archiveArtifact(ana, missing)).code).toBe(
      "not-found",
    );
    expect(refused(await api.archiveArtifact("bad-token", artifact)).code).toBe(
      "unauthenticated",
    );
  });

  test("a person renames an artifact, a repeated title changes nothing, and refusals name their cause", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const { artifact } = await startForm(api, ana);
    const titled = async () =>
      ok(await api.artifacts(ana)).find((a) => a.id === artifact)?.title;
    const renames = async () =>
      ok(await api.artifactEvents(ana, artifact)).events.filter(
        (e) => e.type === "artifact.title-changed",
      ).length;
    expect(await api.renameArtifact(ana, artifact, "New title")).toBeNull();
    expect(await titled()).toBe("New title");
    expect(ok(await api.artifact(ana, artifact)).title).toBe("New title");
    expect(await renames()).toBe(1);
    expect(await api.renameArtifact(ana, artifact, "New title")).toBeNull();
    expect(await renames()).toBe(1);
    const blank = refused(await api.renameArtifact(ana, artifact, "   "));
    expect([blank.status, blank.code]).toEqual([400, "invalid-request"]);
    expect(await titled()).toBe("New title");
    const nobody = refused(
      await api.renameArtifact("bad-token", artifact, "Other"),
    );
    expect([nobody.status, nobody.code]).toEqual([401, "unauthenticated"]);
    const missing = refused(
      await api.renameArtifact(
        ana,
        "00000000-0000-4000-8000-00000000ffff",
        "Other",
      ),
    );
    expect([missing.status, missing.code]).toEqual([404, "not-found"]);
  });

  test("a step gives the caller's own roles", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { flowRun } = ok(await api.startFlowRun(ana, "pair", null));
    expect(ok(await api.step(ana, flowRun, "agree")).callerRoles).toEqual([
      "product",
    ]);
    expect(ok(await api.step(bea, flowRun, "agree")).callerRoles).toEqual([
      "engineering",
    ]);
  });

  test("a reaction from a person without a required role is recorded and does not count", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { flowRun } = ok(await api.startFlowRun(ana, "pair", null));
    ok(await api.react(ana, flowRun, "agree", 1, "approve"));
    const half = ok(await api.step(bea, flowRun, "agree"));
    expect(half.rule).toEqual({
      minPeople: 2,
      roles: ["product", "engineering"],
      counted: ["ana"],
      missingRoles: ["engineering"],
      met: false,
    });
    expect(
      half.current?.reactions.map((r) => [r.person, r.reaction, r.counts]),
    ).toEqual([["ana", "approve", true]]);
    expect(half.current?.reactions[0]?.snapshot).toBeUndefined();
    expect(ok(await api.react(bea, flowRun, "agree", 1, "approve"))).toEqual({
      state: "finished",
    });
  });

  test("the same reaction again records nothing; after a changed input it is recorded (specs/011-reaction-feedback)", async () => {
    const api = await create();
    const ana = await signIn(api, "ana");
    const bea = await signIn(api, "bea");
    const { flowRun } = ok(await api.startFlowRun(ana, "pair-input", null));
    const send = async (token: string) =>
      ok(await api.react(token, flowRun, "agree", 1, "request-revision"));
    expect(await send(ana)).toEqual({ state: "open" });
    expect(await send(ana)).toEqual({ state: "open" });
    const once = ok(await api.step(ana, flowRun, "agree"));
    expect(
      once.current?.reactions.map((r) => [r.person, r.reaction, r.snapshot]),
    ).toEqual([["ana", "request-revision", {}]]);
    ok(await api.saveInput(ana, flowRun, "agree", "remark", 1, "Fine"));
    expect(await send(ana)).toEqual({ state: "open" });
    expect(await send(ana)).toEqual({ state: "open" });
    expect(await send(bea)).toEqual({ state: "writing" });
    const done = ok(await api.step(ana, flowRun, "agree"));
    expect(
      done.current?.reactions.map((r) => [r.person, r.reaction, r.snapshot]),
    ).toEqual([
      ["ana", "request-revision", { remark: "Fine" }],
      ["bea", "request-revision", undefined],
    ]);
  });

  test("unknown flow runs and steps are not found", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const missing = refused(
      await api.step(token, "00000000-0000-4000-8000-000000000000", "ask"),
    );
    expect([missing.status, missing.code]).toEqual([404, "not-found"]);
  });

  test("the updates stream opens, then says the artifact changed after a write", async () => {
    const api = await create();
    const token = await signIn(api, "ana");
    const { flowRun, artifact } = await startForm(api, token);
    const abort = new AbortController();
    const seen: (UpdateEvent | string)[] = [];
    const reading = (async () => {
      for await (const event of api.updates(token, artifact, abort.signal)) {
        seen.push(isApiRefusal(event) ? event.code : event);
        if (event === "open")
          ok(await api.comment(token, flowRun, "ask", 1, "topic", "Hello"));
        if (event === "changed") break;
      }
    })();
    const timeout = new Promise((done) => setTimeout(done, 8000));
    await Promise.race([reading, timeout]);
    abort.abort();
    expect(seen[0]).toBe("open");
    expect(seen).toContain("changed");
  }, 10_000);

  test("the updates stream of an unknown token is refused", async () => {
    const api = await create();
    const abort = new AbortController();
    const seen: unknown[] = [];
    for await (const event of api.updates(
      "not-a-token",
      "00000000-0000-4000-8000-000000000000",
      abort.signal,
    ))
      seen.push(isApiRefusal(event) ? event.code : event);
    expect(seen).toEqual(["unauthenticated"]);
  });
}
