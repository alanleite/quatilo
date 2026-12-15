import { describe, expect, test } from "bun:test";
import type { LocalControl } from "../ports";

export function localControlContract(
  label: string,
  setup: () => Promise<{ path: string; control: LocalControl }>,
) {
  describe(`local control: ${label}`, () => {
    test("probe does not drain; drain is acknowledged after it is requested", async () => {
      const { path, control } = await setup();
      const requests: string[] = [];
      try {
        expect(await control.request(path, "probe")).toBe("unavailable");
        expect(await control.listen(path, (mode) => requests.push(mode))).toBe(
          "listening",
        );
        expect(await control.request(path, "probe")).toBe("ready");
        expect(await control.pid(path)).toBe(process.pid);
        expect(await control.request(path, "hold")).toBe("unavailable");
        expect(await control.request(path, "status")).toBe("unavailable");
        expect(requests).toEqual([]);
        expect(await control.request(path, "invalid" as "probe")).toBe(
          "unavailable",
        );
        expect(requests).toEqual([]);
        expect(await control.request(path, "drain")).toBe("draining");
        expect(await control.request(path, "force")).toBe("cancelling");
        expect(requests).toEqual(["drain", "force"]);
      } finally {
        await control.close();
      }
      expect(await control.request(path, "probe")).toBe("unavailable");
      expect(await control.pid(path)).toBeNull();
    });

    test("a second listener cannot replace the first", async () => {
      const first = await setup();
      const second = await setup();
      try {
        expect(await first.control.listen(first.path, () => {})).toBe(
          "listening",
        );
        expect(await second.control.listen(first.path, () => {})).toBe(
          "unavailable",
        );
        expect(await first.control.request(first.path, "probe")).toBe("ready");
      } finally {
        await second.control.close();
        await first.control.close();
      }
    });

    test("reports drained only when the runner confirms all work is finished", async () => {
      const { path, control } = await setup();
      let drained = false;
      const requests: string[] = [];
      try {
        expect(
          await control.listen(
            path,
            (mode) => requests.push(mode),
            () => (drained ? "drained" : "active"),
          ),
        ).toBe("listening");
        expect(await control.request(path, "status")).toBe("active");
        expect(await control.request(path, "hold")).toBe("unavailable");
        const token = "a".repeat(64);
        expect(await control.fence(path, { action: "acquire", token })).toBe(
          "held",
        );
        expect(await control.request(path, "hold")).toBe("draining");
        expect(requests).toEqual(["hold"]);
        drained = true;
        expect(await control.request(path, "status")).toBe("drained");
        expect(await control.fence(path, { action: "release", token })).toBe(
          "clear",
        );
      } finally {
        await control.close();
      }
    });

    test("a persistent fence prevents a restarted Runner from claiming work", async () => {
      const { path, control } = await setup();
      const token = "a".repeat(64);
      expect(await control.fence(path, { action: "read" })).toBe("clear");
      expect(await control.fence(path, { action: "acquire", token })).toBe(
        "held",
      );
      expect(await control.fence(path, { action: "read" })).toBe("held");
      expect(await control.fence(path, { action: "check", token })).toBe(
        "held",
      );
      expect(
        await control.fence(path, { action: "check", token: "b".repeat(64) }),
      ).toBe("unavailable");
      expect(await control.fence(path, { action: "acquire", token })).toBe(
        "unavailable",
      );
      expect(
        await control.fence(path, { action: "release", token: "b".repeat(64) }),
      ).toBe("unavailable");
      expect(await control.fence(path, { action: "read" })).toBe("held");
      expect(await control.fence(path, { action: "release", token })).toBe(
        "clear",
      );
      expect(await control.fence(path, { action: "read" })).toBe("clear");
    });

    test("one controller cannot listen at two paths concurrently", async () => {
      const { path, control } = await setup();
      try {
        const results = await Promise.all([
          control.listen(path, () => {}),
          control.listen(`${path}-other`, () => {}),
        ]);
        expect(results.toSorted()).toEqual(["listening", "unavailable"]);
      } finally {
        await control.close();
      }
    });

    test("closing during startup waits and leaves no listener", async () => {
      const { path, control } = await setup();
      const starting = control.listen(path, () => {});
      await control.close();
      expect(await starting).toBe("listening");
      expect(await control.request(path, "probe")).toBe("unavailable");
    });
  });
}
