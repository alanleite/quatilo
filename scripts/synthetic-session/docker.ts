#!/usr/bin/env bun
import { spawnSync } from "node:child_process";
import { pinnedImage } from "../../apps/runner/test/fixtures/requests.ts";
import { instrumentRun, relayName, sessionName } from "./docker-args.ts";

const docker = process.env.QUATILO_REAL_DOCKER;
const network = process.env.QUATILO_SYNTHETIC_NETWORK;
const image = process.env.QUATILO_SYNTHETIC_IMAGE;
const log = process.env.QUATILO_SYNTHETIC_LOG;
const scope = process.env.QUATILO_SYNTHETIC_SCOPE;
if (!docker || !network || !image || !log || !scope)
  throw new Error("synthetic Docker wrapper is not configured");

function call(args: readonly string[]) {
  return spawnSync(docker as string, args, { encoding: "utf8" });
}

function required(args: readonly string[]): string {
  const result = call(args);
  if (result.status !== 0)
    throw new Error(`docker ${args[0]} failed: ${result.stderr}`);
  return result.stdout.trim();
}

const args = process.argv.slice(2);
const sessionRun =
  args[0] === "run" && args.some((arg) => arg.startsWith("quatilo.run="));
try {
  if (sessionRun) {
    const name = sessionName(args);
    const relay = relayName(scope, name);
    const internal = required([
      "network",
      "inspect",
      network,
      "--format",
      "{{.Internal}}",
    ]);
    if (internal !== "true") throw new Error("session network is not internal");
    const result = call(
      instrumentRun(args, pinnedImage, image, network, log, scope),
    );
    if (result.status !== 0) {
      process.stderr.write(result.stderr);
      process.exit(result.status ?? 1);
    }
    try {
      const address = required([
        "inspect",
        name,
        "--format",
        `{{(index .NetworkSettings.Networks "${network}").IPAddress}}`,
      ]);
      if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address))
        throw new Error("session has no internal address");
      required([
        "create",
        "--pull",
        "never",
        "--name",
        relay,
        "--label",
        `quatilo.synthetic.scope=${scope}`,
        "--publish",
        "127.0.0.1::4096",
        "--env",
        `SYNTHETIC_RELAY_TARGET=${address}`,
        "--entrypoint",
        "/usr/local/bin/synthetic-provider",
        image,
      ]);
      required(["network", "connect", network, relay]);
      required(["start", relay]);
    } catch (error) {
      call(["rm", "--force", relay, name]);
      throw error;
    }
    process.stdout.write(result.stdout);
  } else if (args[0] === "port" && args[1]?.startsWith("quatilo-run-")) {
    const result = call(["port", relayName(scope, args[1]), ...args.slice(2)]);
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
    process.exitCode = result.status ?? 1;
  } else {
    if (args[0] === "rm")
      for (const name of args.slice(1))
        if (name.startsWith("quatilo-run-"))
          call(["rm", "--force", relayName(scope, name)]);
    const result = spawnSync(docker, args, { stdio: "inherit" });
    process.exitCode = result.status ?? 1;
  }
} catch (error) {
  console.error(String(error));
  process.exitCode = 1;
}
