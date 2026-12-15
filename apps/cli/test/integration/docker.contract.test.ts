// The real Docker starts a real PostgreSQL; the test removes its volume. The
// pull of the PostgreSQL image already present reaches its registry.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { createDocker, docker } from "../../src/adapters/docker.ts";
import { postgresImage } from "../../src/domain/state.ts";
import { dockerContract } from "../../src/testing/docker.contract.ts";
import { disposableParent } from "./installed-release-fixture.ts";

dockerContract("docker", async () => {
  const name = `quatilo-up-test-${process.pid}`;
  const probe = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(),
  });
  const port = probe.port as number;
  probe.stop(true);
  const folder = await realpath(
    await mkdtemp(join(disposableParent(), "q-docker-")),
  );
  const passwordFile = join(folder, "postgres-password");
  await writeFile(passwordFile, "0".repeat(32), { mode: 0o600 });
  return {
    docker,
    absent: createDocker("quatilo-no-such-docker"),
    image: postgresImage,
    name,
    port,
    passwordFile,
    cleanUp: async () => {
      spawnSync("docker", ["rm", "--force", name, `${name}-moved`]);
      spawnSync("docker", ["volume", "rm", "--force", name]);
      await rm(folder, { recursive: true, force: true });
    },
  };
});

test("PostgreSQL reads its password from the private read-only file, which neither docker inspect nor ps shows", async () => {
  const name = `quatilo-up-secret-${process.pid}`;
  const folder = await realpath(
    await mkdtemp(join(disposableParent(), "q-secret-")),
  );
  const password = "5ec7e7".repeat(6);
  const passwordFile = join(folder, "postgres-password");
  await writeFile(passwordFile, password, { mode: 0o600 });
  const probe = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(),
  });
  const port = probe.port as number;
  probe.stop(true);
  try {
    expect(
      await docker.startPostgres({
        name,
        image: postgresImage,
        port,
        passwordFile,
        persistent: true,
      }),
    ).toBe(true);
    expect(await docker.waitReady(name, 60_000)).toBe(true);
    const inspected = spawnSync("docker", ["container", "inspect", name], {
      encoding: "utf8",
    });
    expect(inspected.status).toBe(0);
    expect(inspected.stdout).not.toContain(password);
    const [container] = JSON.parse(inspected.stdout) as [
      {
        Config: { Env: string[] };
        Mounts: {
          Type: string;
          Source: string;
          Destination: string;
          RW: boolean;
        }[];
      },
    ];
    expect(container.Config.Env).toContain(
      "POSTGRES_PASSWORD_FILE=/run/secrets/postgres-password",
    );
    expect(
      container.Config.Env.some((entry) =>
        entry.startsWith("POSTGRES_PASSWORD="),
      ),
    ).toBe(false);
    expect(container.Mounts).toContainEqual(
      expect.objectContaining({
        Type: "bind",
        Destination: "/run/secrets/postgres-password",
        RW: false,
      }),
    );
    const processes = spawnSync("ps", ["-axww", "-o", "args="], {
      encoding: "utf8",
    });
    expect(processes.status).toBe(0);
    expect(processes.stdout).not.toContain(password);
    const sql = postgres(
      `postgresql://quatilo:${password}@127.0.0.1:${port}/quatilo`,
      { max: 1, onnotice: () => {} },
    );
    try {
      expect((await sql`select 1 as one`)[0]?.one).toBe(1);
    } finally {
      await sql.end({ timeout: 5 });
    }
  } finally {
    spawnSync("docker", ["rm", "--force", name]);
    spawnSync("docker", ["volume", "rm", "--force", name]);
    await rm(folder, { recursive: true, force: true });
  }
}, 90_000);

test("a Docker that never answers reports an unknown container state at its timeout", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-silent-docker-"));
  try {
    const command = join(folder, "docker");
    await writeFile(command, "#!/bin/sh\nexec sleep 60\n", { mode: 0o700 });
    const silent = createDocker(command, 300);
    const started = performance.now();
    expect(await silent.containerState("quatilo-up-silent")).toBe("unknown");
    await silent.remove("quatilo-up-silent");
    expect(performance.now() - started).toBeLessThan(10_000);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}, 20_000);
