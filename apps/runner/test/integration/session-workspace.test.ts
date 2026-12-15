import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureWorkspace, sessionWorkspace } from "./setup.ts";

test("the fixture workspace names only its local synthetic provider and models", () => {
  expect(sessionWorkspace()).toBe(fixtureWorkspace);
  const config = JSON.parse(
    readFileSync(join(fixtureWorkspace, "opencode.json"), "utf8"),
  );
  expect(Object.keys(config.provider)).toEqual(["synthetic"]);
  expect(config.provider.synthetic.options.baseURL).toBe(
    "http://127.0.0.1:18080/v1",
  );
  for (const agent of ["child-a", "child-b"]) {
    const text = readFileSync(
      join(fixtureWorkspace, ".opencode/agents", `${agent}.md`),
      "utf8",
    );
    expect(text).toMatch(/^model: synthetic\/(?:go|child)$/m);
  }
});
