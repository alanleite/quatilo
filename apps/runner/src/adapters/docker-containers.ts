// Docker through its command line (research R2). Each command runs in its
// own process group, so a Ctrl-C in the terminal never kills a cleanup.
import { spawn } from "node:child_process";
import type { ContainerSpec } from "../domain/container-spec.ts";
import type {
  ContainerOptions,
  ContainerState,
  StartResult,
} from "../domain/observed.ts";
import type { Containers } from "../ports.ts";

type Run = Readonly<{ code: number; stdout: string; stderr: string }>;

type Docker = (
  args: readonly string[],
  env?: Readonly<Record<string, string>>,
) => Promise<Run>;

/** How the adapter runs Docker; only a test changes it. */
export type DockerCommand = Readonly<{
  /** The program and its first arguments, before Docker's own. */
  command: readonly string[];
  /** How long any command may run before its process group is killed. */
  timeoutMs: number;
  /** The same for `docker run`, which creates the container and its mounts. */
  runTimeoutMs: number;
}>;

// A stalled Docker daemon or virtual machine must never block the Runner, so
// its timeout, a cancel and the cleanup go on: a command that passes its
// limit is killed and answers as a failed one (`unknown` or `failed`).
const dockerCommand: DockerCommand = {
  command: ["docker"],
  timeoutMs: 60_000,
  runTimeoutMs: 120_000,
};

const dockerWith =
  (how: DockerCommand): Docker =>
  (args, env = {}) =>
    new Promise((resolve) => {
      const [program = "docker", ...first] = how.command;
      const child = spawn(program, [...first, ...args], {
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, ...env },
      });
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      let settled = false;
      const settle = (run: Run) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(run);
      };
      const limitMs = args[0] === "run" ? how.runTimeoutMs : how.timeoutMs;
      const timer = setTimeout(() => {
        // The whole group, so nothing the command started outlives it.
        try {
          if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
        } catch {
          // Already gone.
        }
        settle({
          code: -1,
          stdout: "",
          stderr: `docker ${args[0] ?? ""} did not end within ${limitMs} ms and was killed`,
        });
      }, limitMs);
      child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
      child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
      child.on("error", (error) =>
        settle({ code: -1, stdout: "", stderr: String(error) }),
      );
      child.on("close", (code) =>
        settle({
          code: code ?? -1,
          stdout: Buffer.concat(out).toString("utf8"),
          stderr: Buffer.concat(err).toString("utf8"),
        }),
      );
    });

const noSuch = (run: Run): boolean =>
  /no such (object|container|image)/i.test(run.stderr);

const loopback = "127.0.0.1";
const previewFile = "/tmp/quatilo-preview-env";
const previewEntrypoint = [
  "-ec",
  `while [ ! -f ${previewFile} ]; do sleep 0.1; done
while IFS= read -r assignment; do export "$assignment"; done <${previewFile}
exec "$@"`,
  "quatilo-preview",
];

export const runArgs = (
  { preview, ...spec }: ContainerSpec,
  entrypoint?: readonly string[],
): readonly string[] => [
  "run",
  "--detach",
  "--pull",
  "never",
  "--name",
  spec.name,
  ...Object.entries(spec.labels).flatMap(([k, v]) => ["--label", `${k}=${v}`]),
  "--user",
  spec.user,
  "--read-only",
  "--cap-drop",
  spec.capDrop,
  "--security-opt",
  "no-new-privileges",
  "--cpus",
  String(spec.cpus),
  "--memory",
  `${spec.memoryMiB}m`,
  "--memory-swap",
  `${spec.memoryMiB}m`,
  "--pids-limit",
  String(spec.processLimit),
  ...spec.tmpfs.flatMap((path) => ["--tmpfs", path]),
  ...Object.keys(spec.env).flatMap((name) => ["--env", name]),
  ...Object.entries(spec.plainEnv).flatMap(([name, value]) => [
    "--env",
    `${name}=${value}`,
  ]),
  "--workdir",
  spec.workdir,
  ...spec.mounts.flatMap((m) => [
    "--mount",
    `type=bind,src=${m.source},dst=${m.target}${m.readOnly ? ",readonly" : ""}`,
  ]),
  "--publish",
  `${loopback}::${spec.port}`,
  ...(preview?.ports.flatMap((port) => [
    "--publish",
    `${preview.host}::${port}`,
  ]) ?? []),
  ...(entrypoint === undefined ? [] : ["--entrypoint", "/bin/sh"]),
  spec.image,
  ...(entrypoint === undefined ? [] : [...previewEntrypoint, ...entrypoint]),
  ...spec.command,
];

type Binding = Readonly<{ HostIp: string; HostPort: string }>;

type Inspected = Readonly<{
  State?: { Status?: string; OOMKilled?: boolean };
  NetworkSettings?: { Ports?: Record<string, Binding[] | null> };
  HostConfig?: {
    ReadonlyRootfs?: boolean;
    CapDrop?: string[] | null;
    SecurityOpt?: string[] | null;
    Memory?: number;
    MemorySwap?: number;
    NanoCpus?: number;
    PidsLimit?: number | null;
    Tmpfs?: Record<string, string> | null;
    PortBindings?: Record<string, { HostIp: string }[] | null> | null;
  };
  Mounts?: { Destination: string; RW: boolean }[];
  Config?: { Labels?: Record<string, string> | null; User?: string };
}>;

const imageEntrypoint = async (
  docker: Docker,
  image: string,
): Promise<readonly string[] | undefined> => {
  const run = await docker([
    "image",
    "inspect",
    "--format",
    "{{json .Config}}",
    image,
  ]);
  if (run.code !== 0) return undefined;
  try {
    const { Entrypoint: entrypoint } = JSON.parse(run.stdout) as {
      Entrypoint?: unknown;
    };
    if (entrypoint === undefined || entrypoint === null) return [];
    return Array.isArray(entrypoint) &&
      entrypoint.every((arg) => typeof arg === "string")
      ? entrypoint
      : undefined;
  } catch {
    return undefined;
  }
};

const publishedUrl = (
  info: Inspected,
  port: number,
  host: string,
): string | undefined => {
  const bindings = info.NetworkSettings?.Ports?.[`${port}/tcp`];
  const binding = bindings?.[0];
  if (bindings?.length !== 1 || binding?.HostIp !== host) return undefined;
  const hostPort = binding.HostPort;
  if (!/^[1-9]\d{0,4}$/.test(hostPort) || Number(hostPort) > 65535)
    return undefined;
  return `http://${host}:${hostPort}`;
};

const inspectWith = async (
  docker: Docker,
  name: string,
): Promise<Inspected | "missing" | "unknown"> => {
  const run = await docker(["inspect", "--type", "container", name]);
  if (run.code !== 0) return noSuch(run) ? "missing" : "unknown";
  try {
    const parsed = JSON.parse(run.stdout) as Inspected[];
    return parsed[0] ?? "missing";
  } catch {
    return "unknown";
  }
};

export function createDockerContainers(
  how: DockerCommand = dockerCommand,
): Containers {
  const docker = dockerWith(how);
  const inspect = (name: string) => inspectWith(docker, name);

  const startPreview = async (
    spec: ContainerSpec,
    preview: NonNullable<ContainerSpec["preview"]>,
  ): Promise<StartResult> => {
    const info = await inspect(spec.name);
    if (typeof info === "string")
      return { kind: "start-failed", reason: "no verified preview port" };
    const endpoint = publishedUrl(info, spec.port, loopback);
    if (endpoint === undefined)
      return {
        kind: "start-failed",
        reason: "no verified loopback control port",
      };
    const assignments = preview.ports.flatMap((port) => {
      const url = publishedUrl(info, port, preview.host);
      return url === undefined ? [] : [`QUATILO_PREVIEW_URL_${port}=${url}`];
    });
    if (assignments.length !== preview.ports.length)
      return { kind: "start-failed", reason: "no verified preview port" };
    const handedOff = await docker([
      "exec",
      spec.name,
      "/bin/sh",
      "-ec",
      `umask 077; printf '%s\\n' "$@" >${previewFile}.new; mv ${previewFile}.new ${previewFile}`,
      "quatilo-preview",
      ...assignments,
    ]);
    return handedOff.code === 0
      ? { kind: "started", endpoint }
      : {
          kind: "start-failed",
          reason: "cannot pass preview URLs to the container",
        };
  };

  return {
    async imageExists(image) {
      const run = await docker(["image", "inspect", image]);
      if (run.code === 0) return "present";
      return noSuch(run) ? "missing" : "unknown";
    },

    async start(spec): Promise<StartResult> {
      const entrypoint =
        spec.preview === undefined
          ? undefined
          : await imageEntrypoint(docker, spec.image);
      if (spec.preview !== undefined && entrypoint === undefined)
        return {
          kind: "start-failed",
          reason: "cannot read the preview image entrypoint",
        };
      const run = await docker(runArgs(spec, entrypoint), spec.env);
      if (run.code !== 0)
        return { kind: "start-failed", reason: run.stderr.trim() };
      if (spec.preview !== undefined) return startPreview(spec, spec.preview);
      const port = await docker(["port", spec.name, `${spec.port}/tcp`]);
      const line = port.stdout
        .split("\n")
        .find((l) => l.startsWith(`${loopback}:`));
      if (port.code !== 0 || !line)
        return { kind: "start-failed", reason: "no published port" };
      return { kind: "started", endpoint: `http://${line.trim()}` };
    },

    async state(name): Promise<ContainerState> {
      const info = await inspect(name);
      if (info === "missing") return { kind: "missing" };
      if (info === "unknown" || !info.State) return { kind: "unknown" };
      if (info.State.Status === "running")
        return { kind: "running", oomKilled: info.State.OOMKilled === true };
      if (info.State.Status === "exited" || info.State.Status === "dead")
        return {
          kind: "exited",
          oomKilled: info.State.OOMKilled === true,
        };
      return { kind: "unknown" };
    },

    async options(name): Promise<ContainerOptions | "unknown"> {
      const info = await inspect(name);
      if (typeof info === "string" || !info.HostConfig) return "unknown";
      const host = info.HostConfig;
      return {
        readOnlyRoot: host.ReadonlyRootfs === true,
        capDrop: host.CapDrop ?? [],
        noNewPrivileges: (host.SecurityOpt ?? []).some((o) =>
          o.startsWith("no-new-privileges"),
        ),
        memoryBytes: host.Memory ?? 0,
        memorySwapBytes: host.MemorySwap ?? 0,
        nanoCpus: host.NanoCpus ?? 0,
        pidsLimit: host.PidsLimit ?? 0,
        tmpfs: Object.keys(host.Tmpfs ?? {}).toSorted(),
        mounts: (info.Mounts ?? [])
          .map((m) => ({ target: m.Destination, readOnly: !m.RW }))
          .toSorted((a, b) => a.target.localeCompare(b.target)),
        portHosts: Object.values(host.PortBindings ?? {})
          .flatMap((bindings) => bindings ?? [])
          .map((b) => b.HostIp),
        labels: info.Config?.Labels ?? {},
        user: info.Config?.User ?? "",
      };
    },

    async remove(name) {
      const run = await docker(["rm", "--force", name]);
      if (run.code === 0 || noSuch(run)) return "removed";
      return "failed";
    },

    async listLabelled(labels) {
      const run = await docker([
        "ps",
        "--all",
        ...Object.entries(labels).flatMap(([k, v]) => [
          "--filter",
          `label=${k}=${v}`,
        ]),
        "--format",
        "{{.Names}}",
      ]);
      if (run.code !== 0) return "failed";
      return run.stdout.split("\n").filter((line) => line.trim() !== "");
    },

    async list(name) {
      const run = await docker([
        "ps",
        "--all",
        "--filter",
        `name=^/${name}$`,
        "--format",
        "{{.Names}}",
      ]);
      if (run.code !== 0) return "failed";
      return run.stdout.split("\n").filter((line) => line.trim() !== "");
    },
  };
}
