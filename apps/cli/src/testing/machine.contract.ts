// The contract every Machine passes.
import { describe, expect, test } from "bun:test";
import type { Machine } from "../ports.ts";
import type { MachineScenario } from "./machine.fake.ts";

export type MachineHarness = Readonly<{
  machine: Machine;
  /** An existing folder. */
  folder: string;
}>;

export function machineContract(
  name: string,
  setup: (scenario: MachineScenario) => Promise<MachineHarness>,
) {
  const none: MachineScenario = {
    systemd: false,
    lingering: [],
    dockerDesktop: false,
    colima: false,
  };
  describe(`Machine contract: ${name}`, () => {
    test("free space is read from a folder or its nearest existing parent", async () => {
      const h = await setup(none);
      expect(await h.machine.freeBytes(h.folder)).toBeGreaterThan(0);
      expect(
        await h.machine.freeBytes(`${h.folder}/not/yet/created`),
      ).toBeGreaterThan(0);
    });

    test("linger is known only under systemd, per user", async () => {
      const systemd = await setup({
        ...none,
        systemd: true,
        lingering: ["ana"],
      });
      expect(await systemd.machine.linger("ana")).toBe(true);
      expect(await systemd.machine.linger("bia")).toBe(false);
      const other = await setup({ ...none, lingering: ["ana"] });
      expect(await other.machine.linger("ana")).toBeNull();
    });

    test("Docker Desktop's start at sign in and Colima's login service are found", async () => {
      expect(await (await setup(none)).machine.dockerAtLogin()).toEqual([]);
      expect(
        await (
          await setup({ ...none, dockerDesktop: true, colima: true })
        ).machine.dockerAtLogin(),
      ).toEqual(["docker-desktop", "colima"]);
      expect(
        await (await setup({ ...none, colima: true })).machine.dockerAtLogin(),
      ).toEqual(["colima"]);
    });
  });
}
