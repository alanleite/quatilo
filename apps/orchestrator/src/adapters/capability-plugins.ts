import { readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import {
  capability,
  capabilityRequests,
  providerEnvelope,
} from "@quatilo/contracts";
import { load } from "js-yaml";
import {
  pluginFailure as failed,
  interpretPlugin,
  type PluginDeclaration,
  pluginRegistry,
} from "../domain/capability-plugins.ts";
import { canConfigureExperiment } from "../domain/experiment-guard.ts";
import type { CapabilityPlugins, Clock } from "../ports.ts";
import { systemClock } from "./system-clock.ts";

type Prepared = Readonly<{
  declaration: PluginDeclaration;
  folder: string;
  entryPath: string;
  entry: string;
  env: Record<string, string>;
}>;
const worker = join(import.meta.dir, "plugin-worker.ts");
declare const QUATILO_BUNDLED: boolean | undefined;
const bundled = typeof QUATILO_BUNDLED !== "undefined" && QUATILO_BUNDLED;

async function run(
  plugin: Prepared,
  request: unknown,
): Promise<
  { kind: "output"; value: unknown } | { kind: "timeout" | "failed" }
> {
  let child: ReturnType<typeof Bun.spawn<"pipe", "pipe", "ignore">>;
  try {
    child = Bun.spawn(
      [
        process.execPath,
        ...(bundled ? ["plugin-worker"] : ["--no-env-file", worker]),
        plugin.entry,
      ],
      {
        env: plugin.env,
        detached: true,
        cwd: dirname(plugin.entry),
        stdin: "pipe",
        stdout: "pipe",
        stderr: "ignore",
      },
    );
  } catch {
    return { kind: "failed" };
  }
  child.stdin.write(JSON.stringify(request));
  child.stdin.end();
  let timedOut = false;
  const terminate = () => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill();
    }
  };
  const deadline = setTimeout(() => {
    timedOut = true;
    terminate();
  }, plugin.declaration.timeoutMs);
  try {
    const reader = child.stdout.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 65536) {
        terminate();
        await child.exited;
        return { kind: "failed" };
      }
      chunks.push(part.value);
    }
    const output = Buffer.concat(chunks).toString("utf8");
    const exit = await child.exited;
    if (timedOut) return { kind: "timeout" };
    if (exit !== 0) return { kind: "failed" };
    try {
      return { kind: "output", value: JSON.parse(output) };
    } catch {
      return { kind: "failed" };
    }
  } finally {
    clearTimeout(deadline);
    terminate();
  }
}

export async function createCapabilityPlugins(
  workspace: string,
  values: Readonly<Record<string, string>>,
  clock: Clock = systemClock,
  readValues: () => Promise<Readonly<Record<string, string>>> = async () =>
    values,
  connect = true,
): Promise<CapabilityPlugins> {
  const generationId = crypto.randomUUID();
  let invalid = false;
  const registryPath = join(workspace, "plugins", "plugins.yaml");
  const inputs: { path: string; content: Buffer }[] = [];
  const remember = async (path: string) => {
    const content = await readFile(path);
    inputs.push({ path, content });
    return content;
  };
  let missingRegistry = false;
  let content: string;
  try {
    content = (await remember(registryPath)).toString("utf8");
  } catch (error) {
    if ((error as { code?: string }).code !== "ENOENT")
      throw new Error("cannot read plugins registry");
    missingRegistry = true;
    content = "version: 1\nplugins: []\n";
  }
  const parsed = pluginRegistry.safeParse(load(content));
  if (!parsed.success) throw new Error("invalid plugins registry");
  const rootPath = join(workspace, "node_modules");
  const root = parsed.data.plugins.length ? await realpath(rootPath) : "";
  const prepared: Prepared[] = [];
  for (const declaration of parsed.data.plugins) {
    const folder = await realpath(join(root, declaration.package));
    const fromRoot = relative(root, folder);
    if (fromRoot.startsWith("..") || isAbsolute(fromRoot))
      throw new Error("plugin outside node_modules");
    const manifest = JSON.parse(
      (await remember(join(folder, "package.json"))).toString("utf8"),
    );
    if (
      manifest.quatilo?.capability !== declaration.capability ||
      manifest.quatilo?.version !== 1 ||
      !Array.isArray(manifest.quatilo?.variables) ||
      JSON.stringify(manifest.quatilo.variables.toSorted()) !==
        JSON.stringify(declaration.variables.toSorted()) ||
      typeof manifest.quatilo?.entry !== "string"
    )
      throw new Error("invalid plugin manifest");
    const entryPath = resolve(folder, manifest.quatilo.entry);
    const entry = await realpath(entryPath);
    const fromFolder = relative(folder, entry);
    if (fromFolder.startsWith("..") || isAbsolute(fromFolder))
      throw new Error("plugin entry outside package");
    await remember(entry);
    const env: Record<string, string> = {};
    for (const name of declaration.variables) {
      const value = values[name];
      if (value === undefined)
        throw new Error(`missing plugin variable ${name}`);
      env[name] = value;
    }
    const plugin = { declaration, folder, entryPath, entry, env };
    if (!connect) continue;
    const handshake = await run(plugin, {
      capability: declaration.capability,
      version: 1,
      operation: "manifest",
      data: null,
    });
    if (handshake.kind !== "output")
      throw new Error("plugin manifest unavailable");
    const answer = providerEnvelope.safeParse(handshake.value);
    if (
      !answer.success ||
      answer.data.capability !== declaration.capability ||
      answer.data.version !== 1 ||
      answer.data.operation !== "manifest" ||
      answer.data.data !== null
    )
      throw new Error("plugin manifest incompatible");
    prepared.push(plugin);
  }
  const generation = async () => {
    if (invalid) return null;
    try {
      if (missingRegistry) {
        try {
          await readFile(registryPath);
          invalid = true;
        } catch (error) {
          if ((error as { code?: string }).code !== "ENOENT") invalid = true;
        }
      }
      for (const input of inputs) {
        if (!(await readFile(input.path)).equals(input.content)) invalid = true;
      }
      if (root && (await realpath(rootPath)) !== root) invalid = true;
      const currentValues = await readValues();
      for (const plugin of prepared) {
        if (
          (await realpath(join(root, plugin.declaration.package))) !==
          plugin.folder
        )
          invalid = true;
        if ((await realpath(plugin.entryPath)) !== plugin.entry) invalid = true;
        for (const [name, value] of Object.entries(plugin.env))
          if (currentValues[name] !== value) invalid = true;
      }
    } catch {
      invalid = true;
    }
    return invalid ? null : generationId;
  };
  return {
    generation,
    async invoke(request) {
      if (!(await generation())) return failed("stale", false);
      if (
        !capability.safeParse(request.capability).success ||
        typeof request.operation !== "string" ||
        !Number.isFinite(request.maxAgeMs) ||
        request.maxAgeMs < 0 ||
        !Number.isFinite(Date.parse(request.now))
      )
        return failed("invalid-request", false);
      const plugin = prepared.find(
        (item) => item.declaration.capability === request.capability,
      );
      if (!plugin) return failed("not-configured", false);
      const schemas: Record<
        string,
        { safeParse: (data: unknown) => { success: boolean } }
      > = capabilityRequests[request.capability];
      if (
        !Object.hasOwn(schemas, request.operation) ||
        !schemas[request.operation]?.safeParse(request.data).success
      )
        return failed("invalid-request", false);
      if (
        request.capability === "experiments" &&
        (request.operation === "configure" ||
          request.operation === "configureSplit") &&
        !canConfigureExperiment(
          request.experimentHistory ?? { kind: "unknown" },
          (request.data as { experiment: string }).experiment,
        )
      )
        return failed("unknown", false);
      const effect = [
        "deploy",
        "rollback",
        "set",
        "configure",
        "configureSplit",
        "setTarget",
        "end",
        "send",
      ].includes(request.operation);
      const answer = await run(plugin, {
        capability: request.capability,
        version: 1,
        operation: request.operation,
        data: request.data,
      }).catch(() => ({ kind: "failed" as const }));
      if (!(await generation())) return failed("stale", effect);
      return answer.kind === "output"
        ? interpretPlugin(
            { ...request, now: clock.now() },
            answer.value,
            effect,
          )
        : failed(answer.kind, effect);
    },
  };
}
