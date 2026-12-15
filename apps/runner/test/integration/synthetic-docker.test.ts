import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildImage } from "../../../../scripts/synthetic-session/image.ts";
import { createDockerContainers } from "../../src/adapters/docker-containers.ts";
import { createOpenCodeSession } from "../../src/adapters/opencode-session.ts";
import { isFinished } from "../../src/domain/finished.ts";
import { testConfig, testSpec, uniqueRunId } from "../fixtures/requests.ts";
import { fixtureWorkspace, repoRoot } from "./setup.ts";

test("the test relay reaches a real session while its network has no external route", async () => {
  const docker = process.env.QUATILO_REAL_DOCKER ?? Bun.which("docker");
  const scope = process.env.QUATILO_SYNTHETIC_SCOPE;
  const network = process.env.QUATILO_SYNTHETIC_NETWORK;
  const supervisorLog = process.env.QUATILO_SYNTHETIC_LOG;
  if (!docker || !scope || !network || !supervisorLog)
    throw new Error("isolated synthetic test supervisor is required");
  const image = buildImage();
  const root = mkdtempSync(join(dirname(supervisorLog), "probe-"));
  const log = join(root, "unexpected.log");
  const runFolder = join(root, "run");
  const credentials = join(root, "credentials");
  const workspace = join(root, "workspace");
  cpSync(fixtureWorkspace, workspace, { recursive: true });
  writeFileSync(
    join(workspace, "opencode.json"),
    JSON.stringify({
      autoupdate: false,
      provider: {
        synthetic: {
          npm: "@ai-sdk/openai-compatible",
          name: "Synthetic",
          options: { baseURL: "http://127.0.0.1:18080/v1", apiKey: "dummy" },
          models: {
            demo: { name: "Demo", limit: { context: 100000, output: 8192 } },
          },
        },
      },
    }),
  );
  for (const directory of ["versions", "input", "output"])
    mkdirSync(join(runFolder, directory), { recursive: true });
  mkdirSync(credentials);
  writeFileSync(join(runFolder, "input", "input.json"), "null");
  writeFileSync(log, "");
  const keys = {
    QUATILO_REAL_DOCKER: docker,
    QUATILO_SYNTHETIC_NETWORK: network,
    QUATILO_SYNTHETIC_IMAGE: image,
    QUATILO_SYNTHETIC_LOG: log,
    QUATILO_SYNTHETIC_SCOPE: scope,
    OPENROUTER_API_KEY: "synthetic-ambient-sentinel",
  };
  const previous = Object.fromEntries(
    Object.keys(keys).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, keys);
  const containers = createDockerContainers({
    command: ["bun", resolve(repoRoot, "scripts/synthetic-session/docker.ts")],
    timeoutMs: 60_000,
    runTimeoutMs: 120_000,
  });
  const password = "synthetic-password-for-test";
  const spec = testSpec({
    runId: uniqueRunId("synthetic"),
    runFolder,
    workspace,
    serverPassword: password,
    config: testConfig({ credentialsFolder: credentials }),
  });
  try {
    const started = await containers.start(spec);
    expect(started.kind).toBe("started");
    if (started.kind !== "started") throw new Error(started.reason);
    const session = createOpenCodeSession();
    const deadline = Date.now() + 30_000;
    let ready = false;
    while (!ready && Date.now() < deadline) {
      ready = await session.ready({ endpoint: started.endpoint, password });
      if (!ready) await Bun.sleep(200);
    }
    expect(ready).toBe(true);
    const connection = { endpoint: started.endpoint, password };
    const sessionId = `ses_${randomUUID().replaceAll("-", "")}`;
    const messageId = `msg_${randomUUID().replaceAll("-", "")}`;
    expect(
      await session.create(connection, { sessionId, model: "synthetic/demo" }),
    ).toBe("created");
    expect(
      await session.send(connection, {
        sessionId,
        messageId,
        instructions: "synthetic:hello",
        skill: "write-output",
      }),
    ).toEqual({ kind: "sent" });
    let snapshot = await session.snapshot(connection, sessionId, null);
    while (!isFinished(snapshot) && Date.now() < deadline) {
      await Bun.sleep(200);
      snapshot = await session.snapshot(connection, sessionId, null);
    }
    expect({
      finished: isFinished(snapshot),
      unexpected: readFileSync(log, "utf8"),
    }).toEqual({
      finished: true,
      unexpected: "",
    });
    expect(snapshot.complete && snapshot.mainError).toBe(false);
    const record = await session.read(connection, sessionId);
    expect(record).not.toBe("unreadable");
    if (record === "unreadable")
      throw new Error("session evidence is unreadable");
    expect(record.model).toBe("synthetic/demo");
    expect(record.usage?.inputTokens).toBeGreaterThan(0);
    expect(record.usage?.outputTokens).toBeGreaterThan(0);
    const toolSession = `ses_${randomUUID().replaceAll("-", "")}`;
    expect(
      await session.create(connection, {
        sessionId: toolSession,
        model: "synthetic/demo",
      }),
    ).toBe("created");
    expect(
      await session.send(connection, {
        sessionId: toolSession,
        messageId: `msg_${randomUUID().replaceAll("-", "")}`,
        instructions: "synthetic:write-output",
        skill: "write-output",
      }),
    ).toEqual({ kind: "sent" });
    const toolDeadline = Date.now() + 30_000;
    let toolSnapshot = await session.snapshot(connection, toolSession, null);
    while (!isFinished(toolSnapshot) && Date.now() < toolDeadline) {
      await Bun.sleep(200);
      toolSnapshot = await session.snapshot(connection, toolSession, null);
    }
    expect(toolSnapshot.complete && toolSnapshot.mainError).toBe(false);
    expect(isFinished(toolSnapshot)).toBe(true);
    expect(
      readFileSync(join(runFolder, "output/files/spec.md"), "utf8"),
    ).toContain("Written by the test workspace");
    expect(readFileSync(log, "utf8")).toBe("");
    const unexpectedSession = `ses_${randomUUID().replaceAll("-", "")}`;
    expect(
      await session.create(connection, {
        sessionId: unexpectedSession,
        model: "synthetic/demo",
      }),
    ).toBe("created");
    expect(
      await session.send(connection, {
        sessionId: unexpectedSession,
        messageId: `msg_${randomUUID().replaceAll("-", "")}`,
        instructions: "unrecognized synthetic instruction",
        skill: "write-output",
      }),
    ).toEqual({ kind: "sent" });
    const failureDeadline = Date.now() + 30_000;
    let failed = await session.snapshot(connection, unexpectedSession, null);
    while (
      !(failed.complete && failed.mainError) &&
      Date.now() < failureDeadline
    ) {
      await Bun.sleep(200);
      failed = await session.snapshot(connection, unexpectedSession, null);
    }
    expect(failed.complete && failed.mainError).toBe(true);
    expect(readFileSync(log, "utf8")).toContain("unknown model or interaction");
    const malformed = spawnSync(docker, [
      "exec",
      spec.name,
      "sh",
      "-c",
      "printf 'POST /bad HTTP/1.0\\r\\nContent-Length: 0\\r\\n\\r\\n' | nc -w 3 127.0.0.1 18080",
    ]);
    expect(String(malformed.stdout)).toContain("400");
    expect(readFileSync(log, "utf8")).toContain("invalid request");
    const external = spawnSync(docker, [
      "exec",
      spec.name,
      "sh",
      "-c",
      "nc -z -w 2 1.1.1.1 443",
    ]);
    expect(external.status).toBe(1);
    const sentinel = spawnSync(docker, [
      "exec",
      spec.name,
      "sh",
      "-c",
      "env | grep -q synthetic-ambient-sentinel || grep -rqs synthetic-ambient-sentinel /run/workspace /run/input /run/output /run/secrets",
    ]);
    expect(sentinel.status).toBe(1);
  } finally {
    await containers.remove(spec.name);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  }
}, 120_000);
