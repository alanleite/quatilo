// An in-memory Docker: images, containers and volumes as sets, and a registry
// of the images a pull can download.
import { postgresRunArguments } from "../domain/state.ts";
import type { Docker } from "../ports.ts";

export type FakeDocker = Readonly<{
  docker: Docker;
  state: {
    installed: boolean;
    answers: boolean;
    server: string;
    images: Set<string>;
    registry: Set<string>;
    pulled: string[];
    containers: Set<string>;
    volumes: Set<string>;
    ready: boolean;
    /** The password file each started container mounts. */
    passwordFiles: Map<string, string>;
    /** The image each container runs; a test adds an earlier version's container here and to `containers`. */
    containerImages: Map<string, string>;
    /** Containers that exist and are stopped. */
    stopped: Set<string>;
  };
}>;

export function createFakeDocker(
  images: readonly string[] = [],
  registry: readonly string[] = images,
): FakeDocker {
  const state = {
    installed: true,
    answers: true,
    server: "29.0.0",
    images: new Set(images),
    registry: new Set(registry),
    pulled: [] as string[],
    containers: new Set<string>(),
    volumes: new Set<string>(),
    ready: true,
    passwordFiles: new Map<string, string>(),
    containerImages: new Map<string, string>(),
    stopped: new Set<string>(),
  };
  const answering = () => state.installed && state.answers;
  return {
    state,
    docker: {
      answers: async () => answering(),
      version: async () =>
        !state.installed
          ? { kind: "missing" }
          : state.answers
            ? { kind: "answers", server: state.server }
            : { kind: "silent" },
      async pull(image) {
        state.pulled.push(image);
        if (!answering() || !state.registry.has(image)) return false;
        state.images.add(image);
        return true;
      },
      imagePresent: async (image) => answering() && state.images.has(image),
      containerExists: async (name) => state.containers.has(name),
      containerState: async (name) =>
        !state.answers
          ? "unknown"
          : !state.containers.has(name)
            ? "missing"
            : state.stopped.has(name)
              ? "exited"
              : "running",
      async startPostgres(input) {
        const { name, image } = input;
        if (
          state.containers.has(name) ||
          !state.images.has(image) ||
          postgresRunArguments(input) === null
        )
          return false;
        state.passwordFiles.set(name, input.passwordFile);
        state.containerImages.set(name, image);
        state.containers.add(name);
        state.volumes.add(name);
        return true;
      },
      async postgresSetup(name) {
        if (!answering() || !state.containers.has(name)) return null;
        return {
          image: state.containerImages.get(name) ?? "",
          passwordFile: state.passwordFiles.get(name) ?? null,
        };
      },
      async stop(name) {
        if (!answering() || !state.containers.has(name)) return false;
        state.stopped.add(name);
        return true;
      },
      async start(name) {
        if (!answering() || !state.containers.has(name)) return false;
        state.stopped.delete(name);
        return true;
      },
      async rename(from, to) {
        if (
          !answering() ||
          !state.containers.has(from) ||
          state.containers.has(to)
        )
          return false;
        const move = <T>(map: Map<string, T>) => {
          const value = map.get(from);
          map.delete(from);
          if (value !== undefined) map.set(to, value);
        };
        move(state.passwordFiles);
        move(state.containerImages);
        if (state.stopped.delete(from)) state.stopped.add(to);
        state.containers.delete(from);
        state.containers.add(to);
        return true;
      },
      waitReady: async (name) =>
        state.ready && state.containers.has(name) && !state.stopped.has(name),
      async remove(name) {
        state.containers.delete(name);
        state.stopped.delete(name);
        state.passwordFiles.delete(name);
        state.containerImages.delete(name);
      },
    },
  };
}
