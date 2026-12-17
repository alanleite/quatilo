// Following the pull requests an execution run opened until they merge or
// close outside the Orchestrator (specs/112-merged-outside): a merge seen
// on the code host is `pull-request.merged` with `outside`, a close is
// `pull-request.closed-outside`, and either stops the follow.
import { describe, expect, test } from "bun:test";
import type { FactRead } from "../../src/app/handle-fact.ts";
import type { ExecutionRun } from "../../src/domain/run.ts";
import { pullUrl } from "../../src/testing/code-host.fake.ts";
import {
  apiRepository,
  implementYaml,
  reopenFacts,
  uuid,
  webRepository,
} from "../../src/testing/fixtures.ts";
import { done, orchestrator } from "./harness.ts";

type O = ReturnType<typeof orchestrator>;

const withoutMerge = {
  ...implementYaml,
  steps: implementYaml.steps.filter((s) => s.id !== "merge"),
};

/** A run with no merge step whose first session opened the api pull request, finished. */
async function finishedWithPull(o: O, artifact: string) {
  o.workspace.content.executions = { "implement.yaml": withoutMerge };
  await o.approve(artifact);
  const workItem = o.run().waiting as string;
  const number = o.code.control.open(apiRepository, {
    branch: o.run().branch,
    base: "main",
    head: "a1",
  });
  await o.pullRequestReady(
    workItem,
    "api",
    number,
    pullUrl(apiRepository, number),
  );
  await o.endWaiting(done);
  await o.endWaiting(done);
  const run = o.run();
  expect(run.state).toBe("finished");
  return { run, number };
}

const ended = (o: O) =>
  o
    .orchestratorFacts()
    .filter(
      (f) =>
        f.type === "pull-request.merged" ||
        f.type === "pull-request.closed-outside",
    );

const followed = (o: O) => [...o.db.committed().followed.values()];

describe("following a pull request after its run ends", () => {
  test("a merge on the code host is recorded once, with who and when, and stops the follow", async () => {
    const o = orchestrator();
    const { run, number } = await finishedWithPull(o, "art-follow-1");
    expect(followed(o)).toMatchObject([
      {
        artifact: "art-follow-1",
        service: "api",
        number,
        executionRun: run.id,
      },
    ]);
    await o.follow();
    expect(ended(o)).toEqual([]);
    o.code.control.mergeOutside(apiRepository, number, {
      by: "rosa",
      at: "2026-12-17T10:00:00Z",
      commit: "c0ffee",
    });
    await o.follow();
    expect(ended(o)).toEqual([
      expect.objectContaining({
        artifact: "art-follow-1",
        flowRun: run.flowRun,
        actor: { kind: "component", id: "orchestrator" },
        payload: {
          executionRun: run.id,
          service: "api",
          repository: apiRepository,
          number,
          url: pullUrl(apiRepository, number),
          commit: "c0ffee",
          outside: { by: "rosa", at: "2026-12-17T10:00:00Z" },
        },
      }),
    ]);
    expect(followed(o)).toEqual([]);
    await o.follow();
    expect(ended(o)).toHaveLength(1);
    expect(o.reports).toEqual([]);
  });

  test("a close without a merge is pull-request.closed-outside", async () => {
    const o = orchestrator();
    const { run, number } = await finishedWithPull(o, "art-follow-2");
    o.code.control.closeOutside(apiRepository, number, {
      by: "tomas",
      at: "2026-12-17T11:00:00Z",
    });
    await o.follow();
    expect(ended(o)).toEqual([
      expect.objectContaining({
        type: "pull-request.closed-outside",
        payload: {
          executionRun: run.id,
          service: "api",
          repository: apiRepository,
          number,
          url: pullUrl(apiRepository, number),
          by: "tomas",
          at: "2026-12-17T11:00:00Z",
        },
      }),
    ]);
    expect(followed(o)).toEqual([]);
  });

  test("a code host that does not answer is a line for the operator, and the next pass reads again", async () => {
    const o = orchestrator();
    const { number } = await finishedWithPull(o, "art-follow-3");
    o.code.control.mergeOutside(apiRepository, number, { by: null, at: null });
    o.code.control.setDown(true);
    await o.follow();
    expect(ended(o)).toEqual([]);
    expect(o.reports).toEqual([
      expect.stringContaining("cannot be read: the code host does not answer"),
    ]);
    o.code.control.setDown(false);
    await o.follow();
    expect(ended(o)).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ outside: { by: null, at: null } }),
      }),
    ]);
  });

  test("a going run owns its pull requests: nothing is read until it ends", async () => {
    const o = orchestrator();
    o.workspace.content.executions = { "implement.yaml": withoutMerge };
    await o.approve("art-follow-4");
    const workItem = o.run().waiting as string;
    const number = o.code.control.open(apiRepository, {
      branch: o.run().branch,
      base: "main",
      head: "a1",
    });
    await o.pullRequestReady(
      workItem,
      "api",
      number,
      pullUrl(apiRepository, number),
    );
    o.code.control.mergeOutside(apiRepository, number, {
      by: "rosa",
      at: null,
    });
    await o.follow();
    expect(o.code.control.calls()).not.toContain("readState");
    expect(ended(o)).toEqual([]);
    await o.endWaiting({
      outcome: { outcome: "needs", need: "input", reason: "which endpoint?" },
    });
    expect((o.run() as ExecutionRun).state).toBe("cancelled");
    await o.follow();
    expect(ended(o)).toHaveLength(1);
  });

  test("a recorded merge or close stops the follow, and a work item that is not the Orchestrator's follows nothing", async () => {
    const o = orchestrator();
    const { number } = await finishedWithPull(o, "art-follow-5");
    await o.pullRequestReady(
      "40000000-0000-4000-8000-000000000001",
      "web",
      1,
      pullUrl(webRepository, 1),
    );
    expect(followed(o)).toHaveLength(1);
    const run = o.run();
    await o.seed([
      {
        id: "40000000-0000-4000-8000-000000000002",
        type: "pull-request.merged",
        version: 1,
        time: "2026-12-17T10:00:00.000Z",
        producer: "orchestrator",
        actor: { kind: "component", id: "orchestrator" },
        artifact: "art-follow-5",
        flowRun: run.flowRun,
        payload: {
          executionRun: run.id,
          service: "api",
          repository: apiRepository,
          number,
          url: pullUrl(apiRepository, number),
          commit: "c0ffee",
        },
      },
    ]);
    await o.readPullRequestFacts();
    expect(followed(o)).toEqual([]);
    await o.follow();
    expect(o.code.control.calls()).not.toContain("readState");
  });

  test("a service the workspace no longer declares is a line for the operator", async () => {
    const o = orchestrator();
    await finishedWithPull(o, "art-follow-6");
    o.workspace.content.services = {
      "other.yaml": {
        version: 1,
        id: "other",
        repository: webRepository,
        branch: "main",
      },
    };
    await o.follow();
    expect(o.reports).toEqual([
      expect.stringContaining("which the workspace no longer declares"),
    ]);
  });

  test("a reopening that closes a followed pull request records only its own close", async () => {
    const o = orchestrator();
    const { number } = await finishedWithPull(o, "art-follow-7");
    const facts = reopenFacts({
      artifact: "art-follow-7",
      flowRun: "fr-art-follow-7",
      newFlowRun: uuid(7002),
      step: "plan",
      lost: [{ step: "plan", number: 1 }],
      from: 2000,
    });
    await o.seed(facts);
    await o.handle(facts[0] as unknown as FactRead);
    expect(o.code.control.pull(apiRepository, number)?.state).toBe("closed");
    expect(followed(o)).toEqual([]);
    await o.follow();
    expect(o.orchestratorFacts().map((f) => f.type)).toContain(
      "pull-request.closed",
    );
    expect(ended(o)).toEqual([]);
  });

  test("a merge the merge step makes is recorded once, also when the follow reads it before the reader does", async () => {
    const o = orchestrator();
    await o.approve("art-follow-8");
    const workItem = o.run().waiting as string;
    const number = o.code.control.open(apiRepository, {
      branch: o.run().branch,
      base: "main",
      head: "a1",
    });
    await o.pullRequestReady(
      workItem,
      "api",
      number,
      pullUrl(apiRepository, number),
    );
    await o.endWaiting(done);
    await o.endWaiting(done);
    await o.watch();
    expect(o.run().state).toBe("finished");
    await o.followPass();
    expect(followed(o)).toEqual([]);
    await o.follow();
    expect(
      o.orchestratorFacts().filter((f) => f.type === "pull-request.merged"),
    ).toEqual([
      expect.objectContaining({
        payload: expect.not.objectContaining({ outside: expect.anything() }),
      }),
    ]);
  });
});
