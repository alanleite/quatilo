import { describe, expect, test } from "bun:test";
import type { RunnerControl } from "../ports";

export function runnerControlContract(
  label: string,
  setup: () => Promise<{
    path: string;
    client: RunnerControl;
    server: Readonly<{
      listen: (
        path: string,
        stop: (mode: "drain" | "force" | "hold") => void,
        status?: () => "active" | "drained" | "fenced",
      ) => Promise<"listening" | "unavailable">;
      close: () => Promise<void>;
    }>;
  }>,
) {
  describe(`Runner control client: ${label}`, () => {
    test("discovers support without affecting work and confirms each request", async () => {
      const { path, client, server } = await setup();
      const stops: string[] = [];
      try {
        expect(await client.request(path, "probe")).toBe("unavailable");
        expect(await server.listen(path, (mode) => stops.push(mode))).toBe(
          "listening",
        );
        expect(await client.request(path, "probe")).toBe("ready");
        expect(await client.pid(path)).toBe(process.pid);
        expect(stops).toEqual([]);
        expect(await client.request(path, "drain")).toBe("draining");
        expect(await client.request(path, "force")).toBe("cancelling");
        expect(stops).toEqual(["drain", "force"]);
      } finally {
        await server.close();
      }
      expect(await client.request(path, "probe")).toBe("unavailable");
      expect(await client.pid(path)).toBeNull();
    });

    test("a held Runner reports when its work has settled", async () => {
      const { path, client, server } = await setup();
      let drained = false;
      const requests: string[] = [];
      try {
        expect(
          await server.listen(
            path,
            (mode) => requests.push(mode),
            () => (drained ? "drained" : "active"),
          ),
        ).toBe("listening");
        expect(await client.request(path, "status")).toBe("active");
        const token = "a".repeat(64);
        expect(await client.fence(path, { action: "acquire", token })).toBe(
          "held",
        );
        expect(await client.request(path, "hold")).toBe("draining");
        expect(requests).toEqual(["hold"]);
        drained = true;
        expect(await client.request(path, "status")).toBe("drained");
        expect(await client.fence(path, { action: "release", token })).toBe(
          "clear",
        );
      } finally {
        await server.close();
      }
    });

    test("the fence survives a client and rejects another upgrade's token", async () => {
      const { path, client } = await setup();
      const token = "a".repeat(64);
      expect(await client.fence(path, { action: "acquire", token })).toBe(
        "held",
      );
      expect(await client.fence(path, { action: "read" })).toBe("held");
      expect(
        await client.fence(path, { action: "release", token: "b".repeat(64) }),
      ).toBe("unavailable");
      expect(await client.fence(path, { action: "release", token })).toBe(
        "clear",
      );
    });
  });
}
