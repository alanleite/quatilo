import { expect, test } from "bun:test";
import type { ServiceUnit } from "../domain/lifecycle.ts";
import type { ServiceManager } from "../ports.ts";

export function serviceManagerContract(
  label: string,
  setup: () => Promise<{
    manager: ServiceManager;
    unit: ServiceUnit;
    digest: string;
    start: () => Promise<void>;
    cleanup: () => Promise<void>;
  }>,
) {
  test(`service manager: ${label} observes and removes a unit`, async () => {
    const { manager, unit, digest, start, cleanup } = await setup();
    try {
      expect(await manager.state(unit)).toEqual({ kind: "stopped" });
      await start();
      expect((await manager.state(unit)).kind).toBe("running");
      expect(await manager.remove(unit, digest, true)).toBe(false);
      expect(await manager.remove(unit, digest)).toBe(true);
      expect(await manager.state(unit)).toEqual({ kind: "missing" });
      expect(await manager.remove(unit, digest)).toBe(true);
    } finally {
      await cleanup();
    }
  }, 30_000);
}
