// After a reopening (specs/110-reopen-step): the Orchestrator closes the
// artifact's open pull requests with a comment, deletes its branch and
// records `pull-request.closed`; the execution run the reopened flow run's
// end starts prepares its first step from scratch, with the new approvals
// and the carried ones, and every code session names its pull request.
import { describe, expect, test } from "bun:test";
import type { FactRead } from "../../src/app/handle-fact.ts";
import type { Event } from "../../src/domain/facts.ts";
import type { ExecutionRun } from "../../src/domain/run.ts";
import {
  apiRepository,
  implementYaml,
  reopenFacts,
  studioFlowFacts,
  uuid,
  webRepository,
} from "../../src/testing/fixtures.ts";
import { orchestrator, token } from "./harness.ts";

type O = ReturnType<typeof orchestrator>;

const newFlowRun = uuid(7001);

/** A run on the artifact cancelled because its first step needs an input. */
async function cancelled(o: O, artifact: string): Promise<ExecutionRun> {
  await o.approve(artifact);
  await o.endWaiting({
    outcome: { outcome: "needs", need: "input", reason: "which endpoint?" },
  });
  const run = o.run();
  expect(run.state).toBe("cancelled");
  return run;
}

/** Studio's facts of `ana` reopening the plan of the artifact's first run, read by the Orchestrator. */
async function reopenPlan(o: O, artifact: string, from = 2000) {
  const facts = reopenFacts({
    artifact,
    flowRun: `fr-${artifact}`,
    newFlowRun,
    step: "plan",
    lost: [{ step: "plan", number: 1 }],
    from,
  });
  await o.seed(facts);
  const reopened = facts[0] as Event;
  await o.handle(reopened as unknown as FactRead);
  return reopened;
}

const closedFacts = (o: O) =>
  o.orchestratorFacts().filter((f) => f.type === "pull-request.closed");

describe("closing the artifact's pull requests after a reopening", () => {
  test("each open pull request gets the comment and is closed, each branch is deleted, and each close is recorded", async () => {
    const o = orchestrator();
    o.workspace.content.env = `QUATILO_GITHUB_TOKEN=${token}\nQUATILO_STUDIO_WEB_URL=https://studio.example.com/\n`;
    const run = await cancelled(o, "art-reopen-1");
    const api = o.code.control.open(apiRepository, {
      branch: run.branch,
      base: "main",
      head: "a1",
    });
    const web = o.code.control.open(webRepository, {
      branch: run.branch,
      base: "main",
      head: "w1",
    });
    const reopened = await reopenPlan(o, "art-reopen-1");
    const comment = `Closed by Quatilo: ana reopened the step plan of the flow change, so this pull request no longer matches approved work. The step: https://studio.example.com/#/flow-runs/${newFlowRun}/steps/plan`;
    for (const [repository, number] of [
      [apiRepository, api],
      [webRepository, web],
    ] as const) {
      expect(o.code.control.pull(repository, number)).toMatchObject({
        state: "closed",
        comments: [comment],
      });
      expect(o.code.control.hasBranch(repository, run.branch)).toBe(false);
    }
    expect(comment).not.toContain("Safari");
    expect(closedFacts(o)).toEqual([
      expect.objectContaining({
        artifact: "art-reopen-1",
        flowRun: run.flowRun,
        causedBy: reopened.id,
        actor: { kind: "component", id: "orchestrator" },
        payload: {
          executionRun: run.id,
          service: "api",
          repository: apiRepository,
          number: api,
          url: `${apiRepository.replace(/\.git$/, "")}/pull/${api}`,
          branchDeleted: true,
        },
      }),
      expect.objectContaining({
        payload: expect.objectContaining({ service: "web", number: web }),
      }),
    ]);
    expect(o.reports).toEqual([]);
    await o.handle(reopened as unknown as FactRead);
    expect(closedFacts(o)).toHaveLength(2);
  });

  test("without the Studio web app's address the comment says the same without a link", async () => {
    const o = orchestrator();
    const run = await cancelled(o, "art-reopen-2");
    const api = o.code.control.open(apiRepository, {
      branch: run.branch,
      base: "main",
      head: "a1",
    });
    await reopenPlan(o, "art-reopen-2");
    expect(o.code.control.pull(apiRepository, api)?.comments).toEqual([
      "Closed by Quatilo: ana reopened the step plan of the flow change, so this pull request no longer matches approved work.",
    ]);
  });

  test("a branch without a pull request is deleted and nothing is recorded", async () => {
    const o = orchestrator();
    const run = await cancelled(o, "art-reopen-3");
    o.code.control.pushBranch(apiRepository, run.branch);
    await reopenPlan(o, "art-reopen-3");
    expect(o.code.control.hasBranch(apiRepository, run.branch)).toBe(false);
    expect(closedFacts(o)).toEqual([]);
    expect(o.reports).toEqual([]);
  });

  test("an artifact with no execution run asks nothing of the code host", async () => {
    const o = orchestrator();
    o.workspace.content.listeners = {};
    await o.approve("art-reopen-4");
    expect(o.runs()).toEqual([]);
    await reopenPlan(o, "art-reopen-4");
    expect(o.code.control.calls()).toEqual([]);
    expect(closedFacts(o)).toEqual([]);
  });

  test("a code host that does not answer, or refuses, is a line for the operator and never stops the reader", async () => {
    const o = orchestrator();
    const run = await cancelled(o, "art-reopen-5");
    const api = o.code.control.open(apiRepository, {
      branch: run.branch,
      base: "main",
      head: "a1",
    });
    o.code.control.setDown(true);
    const reopened = await reopenPlan(o, "art-reopen-5");
    o.code.control.setDown(false);
    expect(o.code.control.pull(apiRepository, api)?.state).toBe("open");
    expect(o.code.control.hasBranch(apiRepository, run.branch)).toBe(true);
    expect(closedFacts(o)).toEqual([]);
    expect(o.reports.join("\n")).toContain(
      `could not be found after the reopening ${reopened.id}`,
    );
    expect(o.reports.join("\n")).not.toContain(token);
    o.setCodeHost({
      ...o.code.host,
      closePullRequest: async () => ({ refused: "GitHub answered 403" }),
    });
    await o.handle(reopened as unknown as FactRead);
    expect(o.code.control.hasBranch(apiRepository, run.branch)).toBe(true);
    expect(closedFacts(o)).toEqual([]);
    expect(o.reports.at(-1)).toContain("was not closed");
    o.setCodeHost({
      ...o.code.host,
      deleteBranch: async () => ({ unreachable: "GitHub answered 503" }),
    });
    await o.handle(reopened as unknown as FactRead);
    expect(o.code.control.pull(apiRepository, api)?.state).toBe("closed");
    expect(closedFacts(o)).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ number: api, branchDeleted: false }),
      }),
    ]);
    expect(o.reports.at(-1)).toContain("was not deleted");
  });
});

describe("the execution run after a reopened flow run finishes", () => {
  test("it prepares its first step from scratch, with the new and the carried approvals, and names its pull request", async () => {
    const o = orchestrator();
    o.workspace.content.executions = {
      "implement.yaml": {
        ...implementYaml,
        pullRequest: { titlePrefixes: { feature: "feat:", hotfix: "fix:" } },
      },
    };
    o.workspace.content.env = `QUATILO_GITHUB_TOKEN=${token}\nQUATILO_STUDIO_WEB_URL=https://studio.example.com\n`;
    const before = await cancelled(o, "art-reopen-6");
    await reopenPlan(o, "art-reopen-6");
    const second = studioFlowFacts({
      artifact: "art-reopen-6",
      flowRun: newFlowRun,
      flow: "change",
      steps: [{ step: "plan", versions: 2 }],
      from: 3000,
    });
    const finished = second.at(-1) as Event;
    const tagged: Event = {
      id: uuid(3900),
      type: "artifact.tags-changed",
      version: 1,
      time: "2026-12-08T10:10:00.000Z",
      producer: "studio",
      actor: { kind: "component", id: "studio" },
      artifact: "art-reopen-6",
      flowRun: newFlowRun,
      payload: {
        flow: "change",
        added: ["feature"],
        removed: [],
        tags: ["feature"],
      },
    };
    const titled: Event = {
      ...finished,
      payload: { flow: "change", title: "Payment fails on Safari" },
    };
    await o.seed([tagged, ...second.slice(0, -1), titled]);
    await o.handle(titled as unknown as FactRead);
    const again = o.runs().find((r) => r.id !== before.id);
    if (again === undefined) throw new Error("no new run");
    expect(again).toMatchObject({
      flowRun: newFlowRun,
      cause: { kind: "listener" },
      state: "going",
    });
    expect(again.starts[0]?.prepare).toBe("from-scratch");
    const item = o.work().at(-1);
    const versions = (item?.payload.versions ?? []) as {
      name: string;
      version: number;
    }[];
    expect(versions.map((v) => [v.name, v.version])).toEqual([
      ["change-spec", 1],
      ["change-plan", 2],
    ]);
    expect(item?.payload.code).toEqual({
      branch: before.branch,
      prepare: "from-scratch",
      pullRequest: {
        title: "feat: Payment fails on Safari",
        links: [
          "- Artifact: [Payment fails on Safari](https://studio.example.com/#/artifacts/art-reopen-6)",
          "- [change / spec, version 1](https://studio.example.com/#/flow-runs/fr-art-reopen-6/steps/spec/versions/1)",
          `- [change / plan, version 2](https://studio.example.com/#/flow-runs/${newFlowRun}/steps/plan/versions/2)`,
        ].join("\n"),
        footer: `Quatilo execution run ${again.id}, step implement, attempt 1`,
      },
    });
    await o.endItem(again.waiting as string, { outcome: { outcome: "done" } });
    const validate = o.work().at(-1);
    expect(validate?.payload.code).toMatchObject({
      prepare: "continue",
      pullRequest: {
        footer: `Quatilo execution run ${again.id}, step validate, attempt 2`,
      },
    });
  });

  test("an invalid Studio web app address is a line for the operator, and the links are text", async () => {
    const o = orchestrator();
    o.workspace.content.env = `QUATILO_GITHUB_TOKEN=${token}\nQUATILO_STUDIO_WEB_URL=studio.example.com\n`;
    await o.approve("art-reopen-7");
    const code = o.work().at(-1)?.payload.code as
      | { pullRequest?: { links?: string } }
      | undefined;
    expect(code?.pullRequest?.links ?? "").toStartWith(
      "- Artifact: Artifact art-reopen-7 (art-reopen-7)",
    );
    expect(o.reports.join("\n")).toContain("QUATILO_STUDIO_WEB_URL");
  });
});
