// In-memory containers: a test decides which images exist, makes containers
// exit, and makes removal or listing fail.
import type { ContainerSpec } from "../domain/container-spec.ts";
import type { ContainerOptions, ContainerState } from "../domain/observed.ts";
import type { Containers } from "../ports.ts";

export type FakeContainers = Readonly<{
  containers: Containers;
  addImage: (image: string) => void;
  exit: (name: string, oomKilled?: boolean) => void;
  /** A process inside the running container is killed for memory; the container runs on. */
  oomKillInside: (name: string) => void;
  /** The container disappears, as when someone else removes it. */
  vanish: (name: string) => void;
  failRemove: (name: string) => void;
  failList: () => void;
  dockerDown: () => void;
  started: () => readonly ContainerSpec[];
}>;

export function createFakeContainers(): FakeContainers {
  const images = new Set<string>();
  const live = new Map<
    string,
    { spec: ContainerSpec; state: ContainerState }
  >();
  const removeFails = new Set<string>();
  const startedSpecs: ContainerSpec[] = [];
  let listFails = false;
  let down = false;
  let port = 40000;

  const options = ({ preview, ...spec }: ContainerSpec): ContainerOptions => ({
    readOnlyRoot: spec.readOnlyRoot,
    capDrop: [spec.capDrop],
    noNewPrivileges: spec.noNewPrivileges,
    memoryBytes: spec.memoryMiB * 1024 * 1024,
    memorySwapBytes: spec.memoryMiB * 1024 * 1024,
    nanoCpus: Math.round(spec.cpus * 1e9),
    pidsLimit: spec.processLimit,
    tmpfs: [...spec.tmpfs].toSorted(),
    mounts: spec.mounts
      .map((m) => ({ target: m.target, readOnly: m.readOnly }))
      .toSorted((a, b) => a.target.localeCompare(b.target)),
    portHosts: ["127.0.0.1", ...(preview?.ports.map(() => preview.host) ?? [])],
    labels: spec.labels,
    user: spec.user,
  });

  return {
    containers: {
      imageExists: async (image) =>
        down ? "unknown" : images.has(image) ? "present" : "missing",
      start: async (spec) => {
        if (down) return { kind: "start-failed", reason: "docker down" };
        if (!images.has(spec.image))
          return { kind: "start-failed", reason: "no such image" };
        if (live.has(spec.name))
          return { kind: "start-failed", reason: "name in use" };
        startedSpecs.push(spec);
        const exited = spec.command.includes("--version");
        live.set(spec.name, {
          spec,
          state: exited
            ? { kind: "exited", oomKilled: false }
            : { kind: "running", oomKilled: false },
        });
        port += 1;
        return { kind: "started", endpoint: `http://127.0.0.1:${port}` };
      },
      state: async (name) => {
        if (down) return { kind: "unknown" };
        return live.get(name)?.state ?? { kind: "missing" };
      },
      options: async (name) => {
        const entry = live.get(name);
        return entry && !down ? options(entry.spec) : "unknown";
      },
      remove: async (name) => {
        if (down || removeFails.has(name)) return "failed";
        live.delete(name);
        return "removed";
      },
      list: async (name) => {
        if (down || listFails) return "failed";
        return live.has(name) ? [name] : [];
      },
      listLabelled: async (labels) => {
        if (down || listFails) return "failed";
        return [...live.values()]
          .filter((entry) =>
            Object.entries(labels).every(
              ([k, v]) => entry.spec.labels[k] === v,
            ),
          )
          .map((entry) => entry.spec.name);
      },
    },
    addImage: (image) => {
      images.add(image);
    },
    exit: (name, oomKilled = false) => {
      const entry = live.get(name);
      if (entry)
        live.set(name, {
          spec: entry.spec,
          state: { kind: "exited", oomKilled },
        });
    },
    oomKillInside: (name) => {
      const entry = live.get(name);
      if (entry?.state.kind === "running")
        live.set(name, {
          spec: entry.spec,
          state: { kind: "running", oomKilled: true },
        });
    },
    vanish: (name) => {
      live.delete(name);
    },
    failRemove: (name) => {
      removeFails.add(name);
    },
    failList: () => {
      listFails = true;
    },
    dockerDown: () => {
      down = true;
    },
    started: () => [...startedSpecs],
  };
}
