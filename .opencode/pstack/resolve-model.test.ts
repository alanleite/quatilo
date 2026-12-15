import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseConfig, resolveModel } from "./resolve-model";

test("validates all role values and resolves exact identifiers", () => {
  const mapping = parseConfig(
    JSON.stringify({
      version: 1,
      roles: {
        feature: "provider/model#variant",
        "arena-candidates": ["a/one", "b/two"],
        "code-reviewer": ["a/one", "router/vendor/model-1.0"],
      },
    }),
  );
  expect(mapping.roles.feature).toBe("provider/model#variant");
  expect(mapping.roles["arena-candidates"]).toEqual(["a/one", "b/two"]);
  expect(mapping.roles["code-reviewer"]).toEqual([
    "a/one",
    "router/vendor/model-1.0",
  ]);
  for (const config of [
    '{"version":2,"roles":{}}',
    '{"version":1,"roles":{"unknown":"a/b"}}',
    '{"version":1,"roles":{"feature":"bad"}}',
    '{"version":1,"roles":{"arena-candidates":[]}}',
    '{"version":1,"roles":{"arena-candidates":["a/b","a/b"]}}',
    '{"version":1,"roles":{"code-reviewer":"a/b"}}',
    '{"version":1,"roles":{"code-reviewer":["a/b"]}}',
    '{"version":1,"roles":{"feature":"a//b"}}',
    '{"version":1,"roles":{"feature":"a/b/"}}',
    '{"version":1,"roles":{},"extra":true}',
    '{"version":1,"roles":{},"fallback":"bad"}',
    '{"version":1,"roles":{},"crossJudgeByProvider":{"bad/key":"a/b"}}',
    "{",
  ])
    expect(() => parseConfig(config)).toThrow();
});

test("distinguishes absent file, absent role, configured role and invalid file", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstack-model-test-"));
  try {
    expect(await resolveModel(root, "feature")).toEqual({ status: "absent" });
    const directory = join(root, ".opencode", "pstack");
    await mkdir(directory, { recursive: true });
    const file = join(directory, "models.json");
    await writeFile(file, '{"version":1,"roles":{"feature":"a/b"}}');
    expect(await resolveModel(root, "feature")).toEqual({
      status: "configured",
      value: "a/b",
    });
    expect(await resolveModel(root, "prose")).toEqual({
      status: "unconfigured",
    });
    await writeFile(file, '{"version":1,"roles":{"prose":"wrong"}}');
    await expect(resolveModel(root, "feature")).rejects.toThrow();
    await expect(resolveModel(root, "unknown")).rejects.toThrow();
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        roles: { feature: ["a/one#high", "b/two"] },
        crossJudgeByProvider: { a: "b/judge", b: "a/judge" },
        fallback: "c/default",
      }),
    );
    expect(await resolveModel(root, "feature")).toEqual({
      status: "configured",
      value: ["a/one#high", "b/two"],
      fallback: "c/default",
    });
    expect(await resolveModel(root, "arena-cross-judge", "a")).toEqual({
      status: "configured",
      value: "b/judge",
      fallback: "c/default",
    });
    expect(await resolveModel(root, "arena-cross-judge", "b")).toEqual({
      status: "configured",
      value: "a/judge",
      fallback: "c/default",
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the project configuration is valid and names at least two code reviewers", async () => {
  const root = join(import.meta.dir, "..", "..");
  const result = await resolveModel(root, "code-reviewer");
  expect(result.status).toBe("configured");
  const reviewers = (result as { value: string | string[] }).value;
  expect(Array.isArray(reviewers) && reviewers.length).toBeGreaterThanOrEqual(
    2,
  );
});
