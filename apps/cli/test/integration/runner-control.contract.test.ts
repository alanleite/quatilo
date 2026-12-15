import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalControl } from "@quatilo/runner-control";
import { createRunnerControl } from "../../src/adapters/runner-control";
import { runnerControlContract } from "../../src/testing/runner-control.contract";

const folders: string[] = [];
afterAll(async () => {
  for (const folder of folders)
    await rm(folder, { recursive: true, force: true });
});

runnerControlContract("unix socket", async () => {
  const folder = await mkdtemp(join(tmpdir(), "q-cli-control-"));
  folders.push(folder);
  return {
    path: join(folder, "socket"),
    client: createRunnerControl(),
    server: createLocalControl(),
  };
});

test("the client refuses a socket that speaks a different protocol", async () => {
  const folder = await mkdtemp(join(tmpdir(), "q-cli-control-"));
  folders.push(folder);
  const path = join(folder, "socket");
  const server = createServer((socket) => {
    socket.on("data", () => socket.end("ready\n"));
  });
  await new Promise<void>((done) => server.listen(path, done));
  try {
    expect(await createRunnerControl().request(path, "probe")).toBe(
      "unavailable",
    );
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
});

test("the client refuses a socket that closes without a response", async () => {
  const folder = await mkdtemp(join(tmpdir(), "q-cli-control-"));
  folders.push(folder);
  const path = join(folder, "socket");
  const server = createServer((socket) => socket.destroy());
  await new Promise<void>((done) => server.listen(path, done));
  try {
    expect(await createRunnerControl().request(path, "probe")).toBe(
      "unavailable",
    );
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
});
