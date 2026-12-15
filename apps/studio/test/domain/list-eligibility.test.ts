import { expect, test } from "bun:test";
import { needsAction } from "../../src/domain/list-eligibility.ts";
import { actionAvailable } from "../../src/domain/list.ts";

test("open work needs an eligible person who has not reacted", () => {
  const open = {
    state: "open" as const,
    requiredRoles: ["product"],
    roles: ["product"],
    reacted: false,
    actionAvailable: true,
  };
  expect(needsAction(open)).toBe(true);
  expect(needsAction({ ...open, roles: ["engineering"] })).toBe(false);
  expect(needsAction({ ...open, reacted: true })).toBe(false);
});

test("a failed round can be retried even by the requester", () => {
  expect(
    needsAction({
      state: "failed",
      requiredRoles: [],
      roles: [],
      reacted: true,
      actionAvailable: false,
    }),
  ).toBe(true);
});

test("work being written or already finished is not actionable", () => {
  for (const state of ["writing", "waiting", "finished"] as const)
    expect(
      needsAction({
        state,
        requiredRoles: [],
        roles: [],
        reacted: false,
        actionAvailable: true,
      }),
    ).toBe(false);
});

test("required input can be completed even when no reaction is available", () => {
  const field = { readOnly: false, required: true, input: null };
  const fields = [field];
  expect(actionAvailable(fields, { start: "write" })).toBe(true);
  expect(
    actionAvailable([{ ...field, input: "done" }], { start: "write" }),
  ).toBe(false);
  expect(
    actionAvailable([{ ...field, input: "done" }], { revision: "revise" }),
  ).toBe(true);
});
