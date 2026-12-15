import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export function nativePostgres() {
  const postgres = Bun.which("postgres");
  if (postgres === null)
    throw new Error(
      "Docker is unavailable; put PostgreSQL 17 binaries on PATH",
    );
  const bin = dirname(postgres);
  const command = (name: string, args: string[]) =>
    spawnSync(join(bin, name), args, { encoding: "utf8" });
  const run = (name: string, args: string[]) => {
    const result = command(name, args);
    if (result.status !== 0)
      throw new Error(
        `${name}: ${result.error?.message ?? result.stderr.trim()}`,
      );
    return result.stdout.trim();
  };
  if (!/^postgres \(PostgreSQL\) 17\./.test(run("postgres", ["--version"])))
    throw new Error("Native integration tests require PostgreSQL 17");

  return (register: (remove: () => boolean) => void) => {
    const folder = mkdtempSync(
      join(realpathSync(tmpdir()), "quatilo-test-db-"),
    );
    const data = join(folder, "data");
    const pid = join(data, "postmaster.pid");
    register(() => {
      if (existsSync(pid)) {
        const stop = ["-D", data, "-w", "-t", "10", "stop"];
        if (
          command("pg_ctl", ["-m", "fast", ...stop]).status !== 0 &&
          existsSync(pid) &&
          command("pg_ctl", ["-m", "immediate", ...stop]).status !== 0
        ) {
          console.error(`Could not stop test PostgreSQL at ${data}`);
          return false;
        }
      }
      try {
        rmSync(folder, { recursive: true, force: true });
        return true;
      } catch (error) {
        console.error(
          `Could not remove test PostgreSQL at ${data}: ${String(error)}`,
        );
        return false;
      }
    });

    const password = randomBytes(24).toString("hex");
    const passwordFile = join(folder, "password");
    writeFileSync(passwordFile, `${password}\n`, { mode: 0o600 });
    run("initdb", [
      "-D",
      data,
      "-U",
      "quatilo",
      "--auth=scram-sha-256",
      "--encoding=UTF8",
      "--no-locale",
      "--pwfile",
      passwordFile,
    ]);
    rmSync(passwordFile);
    const socketFolder = folder.replaceAll("\\", "\\\\").replaceAll("'", "''");
    appendFileSync(
      join(data, "postgresql.conf"),
      `\nunix_socket_directories = '${socketFolder}'\n`,
    );

    const log = join(folder, "postgres.log");
    for (let attempt = 1; ; attempt++) {
      const listener = Bun.listen({
        hostname: "127.0.0.1",
        port: 0,
        socket: { data() {} },
      });
      const port = String(listener.port);
      listener.stop();
      try {
        run("pg_ctl", [
          "-D",
          data,
          "-l",
          log,
          "-w",
          "-t",
          "15",
          "-o",
          `-p ${port} -h 127.0.0.1 -F -c synchronous_commit=off -c full_page_writes=off`,
          "start",
        ]);
        return { port, password, data };
      } catch (error) {
        const details = existsSync(log) ? readFileSync(log, "utf8") : "";
        if (
          attempt < 3 &&
          !existsSync(pid) &&
          details.includes("Address already in use")
        ) {
          rmSync(log, { force: true });
          continue;
        }
        console.error(details);
        throw error;
      }
    }
  };
}
