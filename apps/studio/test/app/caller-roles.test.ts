import { describe, expect, test } from "bun:test";
import { studio } from "./harness.ts";

async function reviewStep() {
  const s = studio();
  for (const p of ["ana", "bea", "caio", "dan"]) await s.signIn(p);
  const started = await s.call("POST", "/flow-runs", "ana", { flow: "review" });
  const flowRun = started.body.flowRun as string;
  return { s, step: `/flow-runs/${flowRun}/steps/spec` };
}

describe("the caller's roles on a step", () => {
  test("a person with roles reads them, sorted as the teams give them", async () => {
    const { s, step } = await reviewStep();
    const read = await s.call("GET", step, "caio");
    expect(read.status).toBe(200);
    expect(read.body.callerRoles).toEqual(["engineering", "product"]);
    expect((await s.call("GET", step, "ana")).body.callerRoles).toEqual([
      "product",
    ]);
  });

  test("a member without roles and a person who left the teams read an empty list", async () => {
    const { s, step } = await reviewStep();
    expect((await s.call("GET", step, "dan")).body.callerRoles).toEqual([]);
    s.roles.set({ ana: ["product"] });
    expect((await s.call("GET", step, "bea")).body.callerRoles).toEqual([]);
  });

  test("no other field of the step changes and no hash appears", async () => {
    const { s, step } = await reviewStep();
    const byAna = (await s.call("GET", step, "ana")).body;
    const byBea = (await s.call("GET", step, "bea")).body;
    const { callerRoles: anaRoles, ...anaRest } = byAna;
    const { callerRoles: beaRoles, ...beaRest } = byBea;
    expect(anaRoles).toEqual(["product"]);
    expect(beaRoles).toEqual(["engineering"]);
    expect(anaRest).toEqual(beaRest);
    expect(Object.keys(byAna)).toEqual([
      "artifact",
      "flowRun",
      "flowRunState",
      "selectionRevision",
      "consideredFiles",
      "step",
      "current",
      "round",
      "rule",
      "callerRoles",
      "history",
      "content",
      "actions",
    ]);
    expect(JSON.stringify(s.answers)).not.toContain("sha256:");
  });

  test("when the teams cannot be read the step answers without the field", async () => {
    const { s, step } = await reviewStep();
    s.roles.set({ problems: ["team.yaml: invalid"] });
    const read = await s.call("GET", step, "ana");
    expect(read.status).toBe(200);
    expect("callerRoles" in read.body).toBe(false);
  });

  test("a person who is not signed in is still refused", async () => {
    const { s, step } = await reviewStep();
    expect((await s.call("GET", step, null)).status).toBe(401);
    expect((await s.call("GET", step, "nobody")).status).toBe(401);
  });
});

test("the API contract documents the field", async () => {
  const contract = await Bun.file(
    new URL("../../../../specs/007-studio/contracts/api.md", import.meta.url),
  ).text();
  expect(contract).toContain('"callerRoles": ["product"]');
  expect(contract).toContain(
    "- `callerRoles` lists the roles the caller holds",
  );
});
