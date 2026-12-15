import { expect } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { previewHostAddress } from "@quatilo/contracts";
import { pinnedImage } from "../fixtures/requests.ts";
import { realDockerCommand } from "./setup.ts";

export const dockerExecutable = realDockerCommand.command[0] ?? "docker";
export const previewLoopback = {
  host: "127.0.0.1",
  ports: [3000, 5173],
} as const;

const cleanupBudgetMs = 5_000;
export const previewReadiness = (testTimeoutMs: number): AbortSignal =>
  AbortSignal.timeout(testTimeoutMs - cleanupBudgetMs);

async function runDocker(args: string[], signal?: AbortSignal) {
  const docker = Bun.spawn([dockerExecutable, ...args], {
    stderr: "pipe",
    timeout: realDockerCommand.timeoutMs,
    signal,
  });
  const [output, error, code] = await Promise.all([
    new Response(docker.stdout).text(),
    new Response(docker.stderr).text(),
    docker.exited,
  ]);
  return { output, error, code };
}

const hostProbe = (command: string, args: string[], signal?: AbortSignal) =>
  runDocker(
    [
      "run",
      "--rm",
      "--pull",
      "never",
      "--network",
      "host",
      "--entrypoint",
      command,
      pinnedImage,
      ...args,
    ],
    signal,
  );

export async function dockerLanAddress(signal: AbortSignal): Promise<string> {
  const { output, error, code } = await hostProbe(
    "ip",
    ["-4", "route", "get", "192.0.2.1"],
    signal,
  );
  const address = output.match(/\bsrc ((?:\d{1,3}\.){3}\d{1,3})\b/)?.[1];
  if (code !== 0 || !address || !previewHostAddress.safeParse(address).success)
    throw new Error(
      error || "Docker's host interface has no private IPv4 address",
    );
  return address;
}

export async function previewUrl(
  name: string,
  port: number,
  host: string = previewLoopback.host,
): Promise<string> {
  const { output, error, code } = await runDocker([
    "port",
    name,
    `${port}/tcp`,
  ]);
  const [address, publishedPort, ...extra] = output.trim().split(":");
  if (
    code !== 0 ||
    address !== host ||
    !/^[1-9]\d{0,4}$/.test(publishedPort ?? "") ||
    extra.length
  )
    throw new Error(
      error || `no Docker binding on ${host} for ${name}:${port}`,
    );
  return `http://${address}:${publishedPort}`;
}

export async function servePreview(
  name: string,
  versions: string,
  url: string,
  deadline: AbortSignal,
): Promise<string> {
  writeFileSync(
    join(versions, "respond"),
    `#!/bin/sh
cr=$(printf '\\r')
while IFS= read -r line && [ "$line" != "$cr" ]; do :; done
body="$QUATILO_TEST_CONTAINER $QUATILO_PREVIEW_URL_3000 $QUATILO_PREVIEW_URL_5173"
printf 'HTTP/1.1 200 OK\\r\\nContent-Length: %s\\r\\nConnection: close\\r\\n\\r\\n%s' "\${#body}" "$body"
`,
    { mode: 0o755 },
  );
  const server = Bun.spawn(
    [
      dockerExecutable,
      "exec",
      "--env",
      `QUATILO_TEST_CONTAINER=${name}`,
      name,
      "/bin/sh",
      "-ec",
      `while :; do
  tr '\\0' '\\n' </proc/1/environ | grep '^QUATILO_PREVIEW_URL_' >/tmp/probe-env || :
  if grep -q '^QUATILO_PREVIEW_URL_5173=' /tmp/probe-env; then break; fi
  sleep 0.1
done
while IFS= read -r assignment; do export "$assignment"; done </tmp/probe-env
exec nc -lk -p 3000 -e /run/versions/respond`,
    ],
    { stdout: "ignore", stderr: "pipe" },
  );
  const exited = new AbortController();
  void Promise.all([server.exited, new Response(server.stderr).text()]).then(
    ([code, output]) =>
      exited.abort(
        new Error(`preview process exited (${code}): ${output.trim()}`),
      ),
    (error) => exited.abort(error),
  );

  const signal = AbortSignal.any([deadline, exited.signal]);
  while (!signal.aborted) {
    const probe = await hostProbe(
      "timeout",
      ["-k", "1", "1", "wget", "-qO-", url],
      signal,
    );
    if (probe.code === 0) return probe.output;
    if (probe.code >= 125 && probe.code <= 127)
      throw new Error(`cannot start the Docker preview probe: ${probe.error}`);
    await Bun.sleep(50);
  }
  throw new Error(`preview did not answer at ${url}`, { cause: signal.reason });
}

export async function expectPreviewClosed(url: string) {
  const { hostname, port } = new URL(url);
  const { code } = await hostProbe("nc", ["-z", "-w", "1", hostname, port]);
  expect(code).toBe(1);
}

export async function expectControlGated(url: string) {
  const { code, error } = await hostProbe("timeout", [
    "-k",
    "1",
    "1",
    "wget",
    "-S",
    "-O",
    "/dev/null",
    url,
  ]);
  expect(code).toBe(1);
  expect(error).not.toMatch(/^\s*HTTP\/\d/m);
}
