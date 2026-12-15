import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("compiled web server serves its prebuilt page without the source tree", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-web-compiled-"));
  const asset = join(root, "quatilo-studio-web-bundle.json");
  const executable = join(root, "studio-web");
  const assets = Bun.spawn(
    [
      "bun",
      "--no-env-file",
      resolve(import.meta.dir, "../../src/main.ts"),
      "build-assets",
      asset,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const assetsError = await new Response(assets.stderr).text();
  if ((await assets.exited) !== 0) throw new Error(assetsError);
  const build = Bun.spawn(
    [
      "bun",
      "build",
      "--compile",
      `--asset=${asset}`,
      `--outfile=${executable}`,
      resolve(import.meta.dir, "../../src/main.ts"),
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const buildError = await new Response(build.stderr).text();
  if ((await build.exited) !== 0) throw new Error(buildError);
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port;
  probe.stop(true);
  const child = Bun.spawn(
    [
      executable,
      "serve",
      "--studio",
      "http://127.0.0.1:1",
      "--port",
      `${port}`,
    ],
    { stdout: "ignore", stderr: "pipe", cwd: root },
  );
  try {
    const reader = child.stderr.getReader();
    let output = "";
    while (!output.includes("Studio web app:")) {
      const { done, value } = await reader.read();
      if (done) throw new Error(`compiled server failed: ${output}`);
      output += new TextDecoder().decode(value);
    }
    const response = await fetch(`http://127.0.0.1:${port}/app.js`);
    expect(response.status).toBe(200);
    expect((await response.text()).length).toBeGreaterThan(1000);
  } finally {
    child.kill();
    await child.exited;
    await rm(root, { recursive: true, force: true });
  }
});
