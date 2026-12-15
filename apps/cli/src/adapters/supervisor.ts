import { lstat, unlink } from "node:fs/promises";
import { isAbsolute } from "node:path";
import type { ServiceUnit, UnitState } from "../domain/lifecycle.ts";
import type { Installation, RunnerControl, ServiceManager } from "../ports";

export type Unit = ServiceUnit;

const isStopped = ({ kind }: UnitState) =>
  kind === "stopped" || kind === "failed";
export type SupervisorCommand = (
  argv: readonly string[],
) => Promise<Readonly<{ code: number; output: string }>>;

export async function runSupervisorCommand(
  argv: readonly string[],
): Promise<Readonly<{ code: number; output: string }>> {
  const child = Bun.spawn([...argv], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
    signal: AbortSignal.timeout(30_000),
  });
  try {
    const reader = child.stdout.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > 1024 * 1024)
        throw new Error("supervisor output limit exceeded");
      chunks.push(next.value);
    }
    return {
      code: await child.exited,
      output: new TextDecoder().decode(Buffer.concat(chunks)),
    };
  } catch {
    child.kill();
    await child.exited;
    return { code: -1, output: "" };
  }
}

export function createSupervisor(
  input: Readonly<{
    manager: "systemd" | "launchd";
    domain?: string;
    runner?: Readonly<{ unit: Unit; control: string }>;
    services: readonly Unit[];
    maintenance?: Unit;
    definitionPath?: (unit: Unit) => string;
    control: RunnerControl;
    holdRunner: (
      control: RunnerControl,
      runner: Readonly<{ path: string; token: string; pid: number }>,
      wait: () => Promise<boolean>,
    ) => Promise<
      | Readonly<{ kind: "held" | "unsupported" }>
      | Readonly<{ kind: "blocked"; reason: string }>
    >;
    report: (message: string) => void;
    probe: () => Promise<boolean>;
    verifyDefinitions: () => Promise<boolean>;
    command?: SupervisorCommand;
    wait?: (rollback: boolean) => Promise<boolean>;
    waitForHealth?: () => Promise<boolean>;
    fresh?: boolean;
    persistent?: boolean;
  }>,
): Pick<Installation, "stopRunner" | "stopServices" | "start" | "healthy"> &
  ServiceManager &
  Readonly<{ restartRunner: () => Promise<boolean> }> {
  const command = input.command ?? runSupervisorCommand;
  const units = [
    ...input.services,
    ...(input.runner ? [input.runner.unit] : []),
  ];
  const recorded = [
    ...units,
    ...(input.maintenance ? [input.maintenance] : []),
  ];
  const domain = input.domain ?? "";
  const valid =
    (input.manager === "systemd" || input.manager === "launchd") &&
    units.length > 0 &&
    new Set(recorded.map((unit) => unit.name)).size === recorded.length &&
    recorded.every(
      (unit) =>
        /^[A-Za-z0-9][A-Za-z0-9_.:@-]*$/.test(unit.name) &&
        (input.manager === "systemd"
          ? unit.name.endsWith(".service")
          : typeof unit.definition === "string" && isAbsolute(unit.definition)),
    ) &&
    (input.manager !== "launchd" ||
      (/^(gui|user)\/[0-9]+$/.test(domain) &&
        Number(domain.split("/")[1]) === process.getuid?.())) &&
    (!input.runner || isAbsolute(input.runner.control));

  const exec = async (...args: string[]) => {
    try {
      return await command(args);
    } catch {
      return { code: -1, output: "" };
    }
  };
  const state = async (unit: Unit): Promise<UnitState> => {
    if (!valid) return { kind: "unknown" };
    if (input.manager === "systemd") {
      const result = await exec(
        "systemctl",
        "--user",
        "show",
        unit.name,
        "--property=LoadState",
        "--property=ActiveState",
        "--property=MainPID",
      );
      const fields = new Map<string, string>();
      for (const line of result.output.trim().split("\n")) {
        const at = line.indexOf("=");
        if (at <= 0 || fields.has(line.slice(0, at)))
          return { kind: "unknown" };
        fields.set(line.slice(0, at), line.slice(at + 1));
      }
      if (
        fields.get("LoadState") === "not-found" &&
        fields.get("MainPID") === "0"
      )
        return { kind: "missing" };
      if (result.code !== 0) return { kind: "unknown" };
      if (fields.get("LoadState") !== "loaded") return { kind: "unknown" };
      const active = fields.get("ActiveState");
      const rawPid = fields.get("MainPID");
      if (rawPid === undefined || !/^(0|[1-9][0-9]*)$/.test(rawPid))
        return { kind: "unknown" };
      const pid = Number(rawPid);
      if (active === "active" && Number.isSafeInteger(pid) && pid > 0)
        return { kind: "running", pid };
      if (active === "inactive" && pid === 0) return { kind: "stopped" };
      if (active === "failed" && pid === 0) return { kind: "failed" };
      if (active === "activating" && pid === 0) return { kind: "restarting" };
      if (
        active === "activating" ||
        active === "deactivating" ||
        active === "reloading"
      )
        return { kind: "loaded" };
      return { kind: "unknown" };
    }
    if ((await exec("launchctl", "print", domain)).code !== 0)
      return { kind: "unknown" };
    const result = await exec("launchctl", "print", `${domain}/${unit.name}`);
    if (result.code === 113) return { kind: "stopped" };
    if (result.code !== 0) return { kind: "unknown" };
    const pids = [
      ...result.output.matchAll(/^[ \t]*pid = ([1-9][0-9]*)[ \t]*$/gm),
    ];
    if (
      /^[ \t]*state = running[ \t]*$/m.test(result.output) &&
      pids.length === 1
    ) {
      const number = Number(pids[0][1]);
      if (Number.isSafeInteger(number)) return { kind: "running", pid: number };
    }
    if (
      unit.name === input.maintenance?.name &&
      /^[ \t]*last exit code = -?[1-9][0-9]*[ \t]*$/m.test(result.output)
    )
      return { kind: "failed" };
    return { kind: "loaded" };
  };
  const definition = async (unit: Unit) => {
    const path = input.definitionPath?.(unit);
    if (!path || (input.manager === "launchd" && path !== unit.definition))
      throw new Error(
        "Unit definition is outside the installation's service directory",
      );
    const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (info && (!info.isFile() || info.uid !== process.getuid?.()))
      throw new Error(
        "Unit definition is not a file owned by the installation user",
      );
    return { path, info };
  };
  const settled = async (
    unit: Unit,
    expected: "stopped" | "running" | "absent",
  ) => {
    const deadline = performance.now() + 5_000;
    for (;;) {
      const observed = await state(unit);
      if (
        expected === "absent"
          ? observed.kind === "stopped"
          : expected === "stopped"
            ? isStopped(observed)
            : observed.kind === "running"
      )
        return true;
      if (observed.kind === "unknown" || performance.now() >= deadline)
        return false;
      await Bun.sleep(100);
    }
  };
  const setStartup = async (unit: Unit, enabled: boolean) => {
    if (!input.persistent) return true;
    const action = enabled ? "enable" : "disable";
    const result =
      input.manager === "systemd"
        ? await exec("systemctl", "--user", action, unit.name)
        : await exec("launchctl", action, `${domain}/${unit.name}`);
    return result.code === 0;
  };
  const stop = async (unit: Unit): Promise<boolean> => {
    const before = await state(unit);
    if (before.kind === "unknown") return false;
    if (isStopped(before)) return setStartup(unit, false);
    const result =
      input.manager === "systemd"
        ? await exec("systemctl", "--user", "stop", unit.name)
        : await exec("launchctl", "bootout", `${domain}/${unit.name}`);
    return (
      result.code === 0 &&
      (await settled(unit, "stopped")) &&
      (await setStartup(unit, false))
    );
  };
  const start = async (unit: Unit): Promise<boolean> => {
    const before = await state(unit);
    if (!isStopped(before)) return false;
    if (!(await setStartup(unit, true))) return false;
    if (input.manager === "systemd") {
      if (
        before.kind === "failed" &&
        (await exec("systemctl", "--user", "reset-failed", unit.name)).code !==
          0
      )
        return false;
      if ((await exec("systemctl", "--user", "start", unit.name)).code !== 0)
        return false;
    } else {
      const label = await exec(
        "plutil",
        "-extract",
        "Label",
        "raw",
        "-expect",
        "string",
        "--",
        unit.definition as string,
      );
      if (label.code !== 0 || label.output.trim() !== unit.name) return false;
      if (
        (
          await exec(
            "launchctl",
            "bootstrap",
            domain,
            unit.definition as string,
          )
        ).code !== 0 ||
        (await exec("launchctl", "kickstart", `${domain}/${unit.name}`))
          .code !== 0
      )
        return false;
    }
    return settled(unit, "running");
  };
  let token: string | null = null;
  const fence = async (path: string, value: string) =>
    (await input.control.fence(path, { action: "acquire", token: value })) ===
      "held" ||
    (await input.control.fence(path, { action: "check", token: value })) ===
      "held";
  return {
    async state(unit) {
      const observed = await state(unit);
      if (
        observed.kind !== "missing" &&
        (input.manager !== "launchd" || observed.kind !== "stopped")
      )
        return observed;
      try {
        return { kind: (await definition(unit)).info ? "stopped" : "missing" };
      } catch {
        return { kind: "unknown" };
      }
    },
    async remove(unit, digest, mustBeStopped = false) {
      if (!recorded.some((entry) => entry.name === unit.name)) return false;
      try {
        const before = await state(unit);
        if (before.kind === "unknown") return false;
        if (mustBeStopped && before.kind !== "missing" && !isStopped(before))
          return false;
        const { path, info } = await definition(unit);
        if (
          info &&
          (!digest ||
            new Bun.CryptoHasher("sha256")
              .update(await Bun.file(path).bytes())
              .digest("hex") !== digest)
        )
          return false;
        if (input.manager === "systemd") {
          if (before.kind !== "missing") {
            const fragment = await exec(
              "systemctl",
              "--user",
              "show",
              unit.name,
              "--property=FragmentPath",
              "--value",
            );
            if (fragment.code !== 0 || fragment.output.trim() !== path)
              return false;
            if (
              (await exec("systemctl", "--user", "stop", unit.name)).code !== 0
            )
              return false;
            if (!(await settled(unit, "stopped"))) return false;
          }
          if (info) {
            if (!(await setStartup(unit, false))) return false;
            await unlink(path);
          }
          if ((await exec("systemctl", "--user", "daemon-reload")).code !== 0)
            return false;
          return (await state(unit)).kind === "missing";
        }
        if (before.kind !== "stopped") {
          if (
            (await exec("launchctl", "bootout", `${domain}/${unit.name}`))
              .code !== 0
          )
            return false;
          if (!(await settled(unit, "absent"))) return false;
        }
        if (info) await unlink(path);
        return true;
      } catch {
        return false;
      }
    },
    async restartRunner() {
      const runner = input.runner;
      if (!valid || !runner || !(await input.verifyDefinitions())) return false;
      if (
        (await input.control.fence(runner.control, { action: "read" })) !==
        "clear"
      )
        return false;
      const before = await state(runner.unit);
      const pid = await input.control.pid(runner.control);
      if (before.kind === "running" ? pid !== before.pid : pid !== null)
        return false;
      return (await stop(runner.unit)) && (await start(runner.unit));
    },
    async stopRunner(options) {
      if (!valid) return "failed";
      if (!(await input.verifyDefinitions().catch(() => false)))
        return "failed";
      if (!input.runner) return "stopped";
      token = options.fenceToken;
      const before = await state(input.runner.unit);
      if (before.kind === "unknown" || before.kind === "missing")
        return "failed";
      if (before.kind !== "running") {
        if ((await input.control.pid(input.runner.control)) !== null)
          return "failed";
        if (before.kind === "loaded" && !options.force) return "unsupported";
        if (!(await fence(input.runner.control, options.fenceToken)))
          return "failed";
        if (before.kind === "loaded") {
          input.report("forced upgrade: cancelling local Runner attempts");
          if (!(await stop(input.runner.unit))) return "failed";
        }
        if (before.kind === "restarting") {
          const after = await state(input.runner.unit);
          if (
            (!isStopped(after) && after.kind !== "restarting") ||
            !(await stop(input.runner.unit))
          )
            return "failed";
        }
        return isStopped(await state(input.runner.unit)) &&
          (await setStartup(input.runner.unit, false)) &&
          (await input.control.pid(input.runner.control)) === null
          ? "stopped"
          : "failed";
      }
      const socketPid = await input.control.pid(input.runner.control);
      if (socketPid !== null && socketPid !== before.pid) return "failed";
      if (!options.force) {
        const deadline = performance.now() + 30_000;
        const held = await input.holdRunner(
          input.control,
          {
            path: input.runner.control,
            token: options.fenceToken,
            pid: before.pid,
          },
          input.wait
            ? () => input.wait?.(options.rollback) ?? Promise.resolve(false)
            : async () => {
                await Bun.sleep(250);
                return !options.rollback || performance.now() < deadline;
              },
        );
        if (held.kind === "unsupported") return "unsupported";
        if (held.kind === "blocked")
          return held.reason === "runner drain timed out"
            ? "timeout"
            : "failed";
        const after = await state(input.runner.unit);
        if (after.kind !== "running" || after.pid !== before.pid)
          return "failed";
      } else {
        input.report("forced upgrade: cancelling local Runner attempts");
        if (!(await fence(input.runner.control, options.fenceToken)))
          return "failed";
        if (
          socketPid !== null &&
          (await input.control.request(input.runner.control, "force")) !==
            "cancelling"
        )
          return "failed";
      }
      return (await stop(input.runner.unit)) ? "stopped" : "failed";
    },
    async stopServices() {
      if (!valid) return false;
      for (const unit of input.services) if (!(await stop(unit))) return false;
      return true;
    },
    async start() {
      if (!valid) return false;
      for (const unit of input.services) if (!(await start(unit))) return false;
      if (input.runner) {
        if (token === null && !input.fresh) return false;
        if (!isStopped(await state(input.runner.unit))) return false;
        const fence = await input.control.fence(input.runner.control, {
          action: "read",
        });
        if (fence === "unavailable") return false;
        if (
          fence === "held" &&
          (token === null ||
            (await input.control.fence(input.runner.control, {
              action: "release",
              token,
            })) !== "clear")
        )
          return false;
        if (!(await start(input.runner.unit))) return false;
      }
      return true;
    },
    async healthy() {
      if (!valid) return false;
      const deadline = performance.now() + 30_000;
      for (;;) {
        let ready = await input.verifyDefinitions().catch(() => false);
        for (const unit of units)
          if ((await state(unit)).kind !== "running") ready = false;
        if (input.runner) {
          const running = await state(input.runner.unit);
          if (
            running.kind !== "running" ||
            (await input.control.pid(input.runner.control)) !== running.pid
          )
            ready = false;
        }
        if (ready && (await input.probe().catch(() => false))) return true;
        if (input.waitForHealth) {
          if (!(await input.waitForHealth())) return false;
        } else {
          await Bun.sleep(250);
          if (performance.now() >= deadline) return false;
        }
      }
    },
  };
}
