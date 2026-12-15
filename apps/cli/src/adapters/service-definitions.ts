import { isAbsolute, join } from "node:path";
import {
  runSupervisorCommand,
  type SupervisorCommand,
  type Unit,
} from "./supervisor";

type Component = Readonly<{
  unit: Unit;
  program: "studio" | "orchestrator" | "runner" | "studio-web" | "dashboard";
}>;

export async function serviceDefinitionPaths(
  input: Readonly<{
    manager: "launchd" | "systemd";
    components: readonly Component[];
    command?: SupervisorCommand;
  }>,
): Promise<readonly string[] | null> {
  const command = input.command ?? runSupervisorCommand;
  const paths: string[] = [];
  try {
    for (const component of input.components) {
      if (!/^[A-Za-z0-9][A-Za-z0-9_.:@-]*$/.test(component.unit.name))
        return null;
      if (input.manager === "launchd") {
        if (
          !component.unit.definition ||
          !isAbsolute(component.unit.definition)
        )
          return null;
        paths.push(component.unit.definition);
      } else if (input.manager === "systemd") {
        const result = await command([
          "systemctl",
          "--user",
          "show",
          component.unit.name,
          "--property=FragmentPath",
          "--property=DropInPaths",
        ]);
        if (result.code !== 0) return null;
        const fields = new Map<string, string>();
        for (const line of result.output.trim().split("\n")) {
          const at = line.indexOf("=");
          if (at <= 0 || fields.has(line.slice(0, at))) return null;
          fields.set(line.slice(0, at), line.slice(at + 1));
        }
        const fragment = fields.get("FragmentPath");
        const dropins = fields.get("DropInPaths");
        if (
          !fragment ||
          fragment.startsWith("/run/") ||
          fragment.startsWith("/var/run/") ||
          dropins === undefined
        )
          return null;
        const files = [fragment, ...dropins.split(" ").filter(Boolean)];
        if (
          files.some(
            (file) =>
              !/^\/[A-Za-z0-9_./@:-]+$/.test(file) ||
              file === "/dev/null" ||
              file.startsWith("/run/") ||
              file.startsWith("/var/run/"),
          )
        )
          return null;
        paths.push(...files);
      } else return null;
    }
    return [...new Set(paths)].toSorted();
  } catch {
    return null;
  }
}

export function createDefinitionVerifier(
  input: Readonly<{
    manager: "launchd" | "systemd";
    installation: string;
    components: readonly Component[];
    workspace: string;
    runnerConfig?: string;
    studioUrl?: string;
    runnerControl?: string;
    command?: SupervisorCommand;
  }>,
): (
  observed?: Map<Component["program"], readonly string[]>,
) => Promise<boolean> {
  const command = input.command ?? runSupervisorCommand;
  return async (observed) => {
    if (
      !isAbsolute(input.installation) ||
      (input.manager !== "systemd" && input.manager !== "launchd") ||
      input.components.length === 0 ||
      new Set(input.components.map((component) => component.unit.name)).size !==
        input.components.length ||
      new Set(input.components.map((component) => component.program)).size !==
        input.components.length
    )
      return false;
    try {
      for (const component of input.components) {
        if (
          !/^[A-Za-z0-9][A-Za-z0-9_.:@-]*$/.test(component.unit.name) ||
          ![
            "studio",
            "orchestrator",
            "runner",
            "studio-web",
            "dashboard",
          ].includes(component.program) ||
          (input.manager === "systemd" &&
            !component.unit.name.endsWith(".service"))
        )
          return false;
        const legacy = join(input.installation, "current", component.program);
        const bundled = join(input.installation, "current", "quatilo");
        if (!/^[A-Za-z0-9_./-]+$/.test(bundled)) return false;
        let executable: unknown;
        let args: string[];
        if (input.manager === "systemd") {
          const result = await command([
            "systemctl",
            "--user",
            "show",
            component.unit.name,
            "--property=ExecStart",
            "--property=TriggeredBy",
          ]);
          if (result.code !== 0) return false;
          const lines = result.output.trim().split("\n");
          const starts = lines.filter((line) => line.startsWith("ExecStart="));
          const triggers = lines.filter((line) =>
            line.startsWith("TriggeredBy="),
          );
          if (
            starts.length !== 1 ||
            triggers.length !== 1 ||
            triggers[0] !== "TriggeredBy="
          )
            return false;
          if ((starts[0].match(/\{\s*path=/g) ?? []).length !== 1) return false;
          const match =
            /^ExecStart=\{\s*path=([^ ;]+)\s*;\s*argv\[\]=([^;]+?)\s*;/.exec(
              starts[0],
            );
          if (!match) return false;
          executable = match[1];
          args = match[2].trim().split(/\s+/);
          if (args.some((arg) => !/^[A-Za-z0-9_./:=@-]+$/.test(arg)))
            return false;
        } else if (input.manager === "launchd") {
          if (
            !component.unit.definition ||
            !isAbsolute(component.unit.definition)
          )
            return false;
          const result = await command([
            "plutil",
            "-convert",
            "json",
            "-o",
            "-",
            "--",
            component.unit.definition,
          ]);
          if (result.code !== 0) return false;
          const value: unknown = JSON.parse(result.output);
          if (typeof value !== "object" || value === null) return false;
          const plist = value as Record<string, unknown>;
          if (
            plist.Label !== component.unit.name ||
            [
              "Sockets",
              "MachServices",
              "QueueDirectories",
              "WatchPaths",
              "StartInterval",
              "StartCalendarInterval",
            ].some((key) => Object.hasOwn(plist, key)) ||
            !Array.isArray(plist.ProgramArguments) ||
            !plist.ProgramArguments.every((arg) => typeof arg === "string")
          )
            return false;
          args = plist.ProgramArguments;
          executable = plist.Program === undefined ? args[0] : plist.Program;
        } else return false;
        const direct = executable === bundled;
        if (
          (!direct && executable !== legacy) ||
          args[0] !== executable ||
          args[1] !== "serve" ||
          (direct && args[2] !== component.program)
        )
          return false;
        const serviceArgs = args.slice(direct ? 3 : 2);
        if (component.program === "dashboard") {
          if (
            !direct ||
            serviceArgs.length !== 2 ||
            serviceArgs[0] !== "--port" ||
            !/^[1-9][0-9]{0,4}$/.test(serviceArgs[1] ?? "") ||
            Number(serviceArgs[1]) > 65535
          )
            return false;
          observed?.set(component.program, serviceArgs);
          continue;
        }
        const option = (name: string, value: string | undefined) => {
          const positions = serviceArgs.flatMap((arg, index) =>
            arg === name ? [index] : [],
          );
          return (
            value !== undefined &&
            positions.length === 1 &&
            serviceArgs[positions[0] + 1] === value
          );
        };
        if (!option("--workspace", input.workspace)) return false;
        if (
          component.program === "studio-web" &&
          !option("--studio", input.studioUrl)
        )
          return false;
        if (component.program === "runner") {
          if (
            !input.runnerControl ||
            !isAbsolute(input.runnerControl) ||
            !option("--control", input.runnerControl) ||
            !option("--config", input.runnerConfig)
          )
            return false;
        }
        observed?.set(component.program, serviceArgs);
      }
      return true;
    } catch {
      return false;
    }
  };
}
