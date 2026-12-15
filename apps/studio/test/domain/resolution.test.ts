import { describe, expect, test } from "bun:test";
import { resolutionRequest } from "../../src/domain/resolution.ts";

const run = "00000000-0000-4000-8000-000000000001";
const base = {
  artifact: "artifact",
  run,
  person: "ana",
  roles: ["engineering"],
  restartRoles: new Map([["implement", ["engineering"]]]),
  note: " Fixed in GitHub ",
  now: "2026-12-14T00:00:00Z",
  id: "00000000-0000-4000-8000-000000000002",
  facts: [
    {
      type: "execution-run.started",
      payload: { executionRun: run, execution: { id: "implement" } },
    },
    {
      type: "execution-run.stopped",
      payload: { executionRun: run, kind: "merge-unknown" },
    },
  ],
};

describe("resolution requests", () => {
  test("authorizes a stopped run and trims the note", () => {
    expect(resolutionRequest(base)).toMatchObject({
      type: "execution-run.resolution-requested",
      actor: { kind: "person", id: "ana" },
      payload: { executionRun: run, note: "Fixed in GitHub" },
    });
  });

  test("refuses missing role, blank note and duplicate requests", () => {
    expect(resolutionRequest({ ...base, roles: [] })).toMatchObject({
      code: "role-required",
    });
    expect(resolutionRequest({ ...base, note: " " })).toMatchObject({
      code: "invalid-request",
    });
    expect(
      resolutionRequest({
        ...base,
        facts: [
          ...base.facts,
          {
            id: base.id,
            type: "execution-run.resolution-requested",
            payload: { executionRun: run },
          },
        ],
      }),
    ).toMatchObject({ code: "execution-run-going" });
  });

  test("a rejected request can be tried again, but a resolved run cannot", () => {
    const request = {
      id: base.id,
      type: "execution-run.resolution-requested",
      payload: { executionRun: run },
    };
    const rejected = {
      type: "execution-run.resolution-rejected",
      payload: { executionRun: run, request: base.id },
    };
    expect(
      resolutionRequest({ ...base, facts: [...base.facts, request, rejected] }),
    ).toMatchObject({ type: "execution-run.resolution-requested" });
    expect(
      resolutionRequest({
        ...base,
        facts: [
          ...base.facts,
          request,
          {
            type: "execution-run.resolved",
            payload: { executionRun: run, request: base.id },
          },
        ],
      }),
    ).toMatchObject({ code: "execution-run-going" });
  });

  test.each(["resource-check", "external-merge"] as const)(
    "a %s request names the current hold and can be retried after rejection",
    (kind) => {
      const held = {
        id: "hold",
        type: "execution-rollout.wait-changed",
        payload: { executionRun: run, pending: { kind, reason: "Held" } },
      };
      const facts = [...base.facts.slice(0, 1), held];
      const request = resolutionRequest({ ...base, facts });
      expect(request).toMatchObject({
        type: "execution-run.resolution-requested",
        causedBy: held.id,
      });
      expect(resolutionRequest({ ...base, facts, roles: [] })).toMatchObject({
        code: "role-required",
      });
      expect(
        resolutionRequest({ ...base, facts: [...facts, request] }),
      ).toMatchObject({ code: "execution-run-going" });
      expect(
        resolutionRequest({
          ...base,
          facts: [
            ...facts,
            request,
            {
              type: "execution-run.resolution-rejected",
              payload: { executionRun: run, request: base.id },
            },
            { ...held, id: "next-hold" },
          ],
        }),
      ).toMatchObject({ causedBy: "next-hold" });
      expect(
        resolutionRequest({
          ...base,
          facts: [
            ...facts,
            { ...held, payload: { ...held.payload, pending: null } },
          ],
        }),
      ).toMatchObject({ code: "execution-run-going" });
    },
  );
});
