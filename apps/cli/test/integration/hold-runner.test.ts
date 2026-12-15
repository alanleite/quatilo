import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalControl } from "@quatilo/runner-control";
import { createRunnerControl } from "../../src/adapters/runner-control";
import { holdRunner } from "../../src/app/hold-runner";

test("the controller fences and holds a local Runner before confirming drain", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-hold-"));
  const path = join(root, "socket");
  const token = "a".repeat(64);
  const server = createLocalControl();
  const client = createRunnerControl();
  let state: "active" | "drained" = "active";
  try {
    expect(
      await server.listen(
        path,
        (mode) => {
          if (mode === "hold") state = "drained";
        },
        () => state,
      ),
    ).toBe("listening");
    expect(
      await holdRunner(
        client,
        { path, token, pid: process.pid },
        async () => false,
      ),
    ).toEqual({
      kind: "held",
    });
    expect(await client.fence(path, { action: "read" })).toBe("held");
    expect(await client.fence(path, { action: "release", token })).toBe(
      "clear",
    );
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
