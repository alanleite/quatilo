import { afterAll, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalControl } from "../../src/adapters/local-control";
import { localControlContract } from "../../src/testing/local-control.contract";

const folders: string[] = [];
afterAll(async () => {
  for (const folder of folders)
    await rm(folder, { recursive: true, force: true });
});

localControlContract("unix socket", async () => {
  const root = await mkdtemp(join(tmpdir(), "q-control-"));
  folders.push(root);
  return { path: join(root, "control"), control: createLocalControl() };
});

test("control refuses a shared directory and does not replace an existing file", async () => {
  const root = await mkdtemp(join(tmpdir(), "q-control-"));
  folders.push(root);
  const path = join(root, "control");
  const control = createLocalControl();
  await chmod(root, 0o755);
  expect(await control.listen(path, () => {})).toBe("unavailable");
  await chmod(root, 0o700);
  await writeFile(path, "keep");
  expect(await control.listen(path, () => {})).toBe("unavailable");
  expect(await Bun.file(path).text()).toBe("keep");
});

test("control refuses an unrepresentable socket path", async () => {
  const root = await mkdtemp(join(tmpdir(), "q-control-"));
  folders.push(root);
  const path = join(root, "x".repeat(300));
  const control = createLocalControl();
  expect(await control.listen(path, () => {})).toBe("unavailable");
  expect(await control.request(path, "probe")).toBe("unavailable");
});

test("control refuses an unprotected writable ancestor", async () => {
  const root = await mkdtemp(join(tmpdir(), "q-control-"));
  folders.push(root);
  await chmod(root, 0o777);
  const child = join(root, "private");
  await mkdir(child, { mode: 0o700 });
  const control = createLocalControl();
  try {
    expect(await control.listen(join(child, "control"), () => {})).toBe(
      "unavailable",
    );
  } finally {
    await control.close();
  }
});

test("a linked fence is held but never followed or replaced", async () => {
  const root = await mkdtemp(join(tmpdir(), "q-control-"));
  folders.push(root);
  const path = join(root, "control");
  const target = join(root, "target");
  const token = "a".repeat(64);
  await writeFile(target, token);
  await symlink(target, `${path}.hold`);
  const control = createLocalControl();
  expect(await control.fence(path, { action: "read" })).toBe("held");
  expect(await control.fence(path, { action: "acquire", token })).toBe(
    "unavailable",
  );
  expect(await control.fence(path, { action: "release", token })).toBe(
    "unavailable",
  );
  expect(await Bun.file(target).text()).toBe(token);
});
