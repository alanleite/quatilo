import { describe, expect, test } from "bun:test";
import { ideaYaml, reviewYaml } from "../../src/testing/fixtures.ts";
import { studio } from "./harness.ts";

describe("skill-free form steps", () => {
  test("approves snapshots and sends counted answers to the next round", async () => {
    const s = studio();
    s.workspace.files.flows = [
      {
        file: "idea.yaml",
        content: {
          parsed: {
            ...ideaYaml,
            steps: [
              {
                ...ideaYaml.steps[0],
                skills: {},
                rule: { minPeople: 2, roles: ["product", "engineering"] },
              },
              ideaYaml.steps[1],
            ],
          },
        },
      },
    ];
    for (const person of ["ana", "bea", "dan"]) await s.signIn(person);
    const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
    const step = `/flow-runs/${started.body.flowRun}/steps/describe`;
    expect(s.work()).toHaveLength(0);
    expect(
      (
        await s.call("POST", `${step}/reactions`, "ana", {
          version: 2,
          reaction: "approve",
        })
      ).body.error?.code,
    ).toBe("stale-version");
    expect((await s.call("GET", step, "ana")).body.actions).not.toContain(
      "approve",
    );
    expect(
      (
        await s.call("POST", `${step}/reactions`, "ana", {
          version: 1,
          reaction: "request-revision",
        })
      ).body.error?.code,
    ).toBe("no-revision-skill");
    expect(
      (
        await s.call("POST", `${step}/reactions`, "ana", {
          version: 1,
          reaction: "approve",
        })
      ).body.error?.code,
    ).toBe("required-input");
    for (const person of ["dan", "ana", "bea"]) {
      await s.call("PUT", `${step}/inputs/idea`, person, {
        version: 1,
        value: person,
      });
      const actions = (await s.call("GET", step, person)).body.actions;
      expect(actions).toContain("approve");
      expect(actions).not.toContain("request-revision");
      const reaction = await s.call("POST", `${step}/reactions`, person, {
        version: 1,
        reaction: "approve",
      });
      expect(reaction.body.state).toBe(person === "bea" ? "finished" : "open");
      if (person === "ana") {
        await s.call("PUT", `${step}/inputs/idea`, person, {
          version: 1,
          value: "updated",
        });
        await s.call("POST", `${step}/reactions`, person, {
          version: 1,
          reaction: "approve",
        });
        await s.call("PUT", `${step}/inputs/idea`, person, {
          version: 1,
          value: "draft",
        });
      }
    }
    const payload = s.work()[0]?.event.payload as {
      input: {
        finishedSteps: { approvals: { person: string; snapshot: unknown }[] }[];
      };
    };
    expect(payload.input.finishedSteps[0]?.approvals).toMatchObject([
      { person: "ana", snapshot: { idea: "updated" } },
      { person: "bea", snapshot: { idea: "bea" } },
    ]);
    expect(payload.input.finishedSteps[0]?.approvals).toHaveLength(2);
    expect(s.work()).toHaveLength(1);
    expect(
      (
        await s.call("POST", `${step}/reactions`, "dan", {
          version: 1,
          reaction: "approve",
        })
      ).status,
    ).toBeGreaterThanOrEqual(400);
  });

  test("an omitted rule approves with one person without roles", async () => {
    const s = studio();
    s.workspace.files.flows = [
      {
        file: "idea.yaml",
        content: {
          parsed: {
            ...ideaYaml,
            steps: [
              { ...ideaYaml.steps[0], skills: {}, rule: undefined },
              ideaYaml.steps[1],
            ],
          },
        },
      },
    ];
    await s.signIn("dan");
    const started = await s.call("POST", "/flow-runs", "dan", { flow: "idea" });
    const step = `/flow-runs/${started.body.flowRun}/steps/describe`;
    await s.call("PUT", `${step}/inputs/idea`, "dan", {
      version: 1,
      value: "idea",
    });
    expect(
      (
        await s.call("POST", `${step}/reactions`, "dan", {
          version: 1,
          reaction: "approve",
        })
      ).body.state,
    ).toBe("finished");
    expect(s.committed().facts.map((fact) => fact.type)).toContain(
      "version.approved",
    );
    expect(s.committed().facts.map((fact) => fact.type)).toContain(
      "step.finished",
    );
  });

  test("a skill-driven step with the default rule still sends inputs for revision", async () => {
    const s = studio();
    s.workspace.files.flows = [
      {
        file: "idea.yaml",
        content: {
          parsed: {
            ...ideaYaml,
            steps: [
              { ...ideaYaml.steps[0], rule: undefined },
              ideaYaml.steps[1],
            ],
          },
        },
      },
    ];
    await s.signIn("dan");
    const started = await s.call("POST", "/flow-runs", "dan", { flow: "idea" });
    const step = `/flow-runs/${started.body.flowRun}/steps/describe`;
    await s.call("PUT", `${step}/inputs/idea`, "dan", {
      version: 1,
      value: "idea",
    });
    expect(
      (
        await s.call("POST", `${step}/reactions`, "dan", {
          version: 1,
          reaction: "approve",
        })
      ).body.error?.code,
    ).toBe("inputs-require-review");
    expect(
      (
        await s.call("POST", `${step}/reactions`, "dan", {
          version: 1,
          reaction: "request-revision",
        })
      ).body.state,
    ).toBe("writing");
    expect(s.work()).toHaveLength(1);
  });

  test("a skill-driven step with the default rule approves without inputs", async () => {
    const s = studio();
    const step = reviewYaml.steps[0];
    if (step === undefined) throw new Error("missing review step");
    s.workspace.files.flows = [
      {
        file: "review.yaml",
        content: {
          parsed: {
            ...reviewYaml,
            steps: [
              {
                ...step,
                rule: undefined,
                fields: step.fields.map((field) => ({
                  ...field,
                  readOnly: true,
                })),
              },
            ],
          },
        },
      },
    ];
    await s.signIn("dan");
    const started = await s.call("POST", "/flow-runs", "dan", {
      flow: "review",
    });
    const path = `/flow-runs/${started.body.flowRun}/steps/spec`;
    expect((await s.call("GET", path, "dan")).body.actions).toContain(
      "approve",
    );
    expect(
      (
        await s.call("POST", `${path}/reactions`, "dan", {
          version: 1,
          reaction: "approve",
        })
      ).body.state,
    ).toBe("finished");
  });

  test("a skill-free read-only title remains unset", async () => {
    const s = studio();
    s.workspace.files.flows = [
      {
        file: "idea.yaml",
        content: {
          parsed: {
            ...ideaYaml,
            title: { step: "describe", field: "title" },
            steps: [
              {
                ...ideaYaml.steps[0],
                skills: {},
                fields: [
                  {
                    name: "title",
                    component: "text",
                    props: { label: "Title" },
                    readOnly: true,
                    required: true,
                  },
                ],
              },
            ],
          },
        },
      },
    ];
    await s.signIn("ana");
    const started = await s.call("POST", "/flow-runs", "ana", { flow: "idea" });
    expect(started.status).toBe(201);
    const artifact = await s.call(
      "GET",
      `/artifacts/${started.body.artifact}`,
      "ana",
    );
    expect(artifact.body.title).toBeNull();
  });
});
