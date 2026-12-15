import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { projects } from "./typecheck.ts";

const root = join(import.meta.dir, "..");

test("typecheck finds every workspace on its own, then scripts", () => {
  const onDisk = ["apps", "packages"].flatMap((parent) =>
    readdirSync(join(root, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}`),
  );
  expect(onDisk.length).toBeGreaterThan(0);
  expect(projects()).toEqual([...onDisk.sort(), "scripts"]);
});
