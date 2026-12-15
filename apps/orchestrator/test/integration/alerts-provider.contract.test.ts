import { createHash } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { alertMessageDigest } from "../../src/adapters/alert-message-digest.ts";
import { createCapabilityPlugins } from "../../src/adapters/capability-plugins.ts";
import { alertOperationId } from "../../src/domain/alert-operation.ts";
import { alertsProviderContract } from "../../src/testing/alerts-provider.contract.ts";

const folders: string[] = [];
afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

for (const name of ["alerts-disk-plugin", "alerts-mock-plugin"]) {
  describe(name, () => {
    test("the simulation has no network client", async () => {
      const source = await readFile(
        join(process.cwd(), "examples", name, "index.js"),
        "utf8",
      );
      expect(source).not.toMatch(
        /\b(?:fetch|WebSocket)\s*\(|node:(?:net|http|https|dgram)/,
      );
    });
    async function setup(change?: (source: string) => string) {
      const folder = await mkdtemp(join(tmpdir(), "quatilo-alerts-"));
      folders.push(folder);
      await mkdir(join(folder, "plugins"), { recursive: true });
      await mkdir(join(folder, "state"), { recursive: true });
      await mkdir(join(folder, "node_modules"), { recursive: true });
      await cp(
        join(process.cwd(), "examples", name),
        join(folder, "node_modules", name),
        {
          recursive: true,
        },
      );
      const entry = join(folder, "node_modules", name, "index.js");
      const original = await readFile(entry, "utf8");
      if (change !== undefined) {
        const altered = change(original);
        expect(altered).not.toBe(original);
        await writeFile(entry, altered);
      }
      await writeFile(
        join(folder, "plugins", "plugins.yaml"),
        `version: 1\nplugins:\n  - capability: alerts\n    package: ${name}\n    version: 1\n    variables: [ALERTS_PATH, ALERTS_TIME]\n    timeoutMs: 2000\n`,
      );
      const values = {
        ALERTS_PATH: join(folder, "state"),
        ALERTS_TIME: "2026-12-12T00:00:00.000Z",
      };
      return {
        folder,
        values,
        entry,
        original,
        provider: await createCapabilityPlugins(folder, values, {
          now: () => values.ALERTS_TIME,
        }),
      };
    }
    alertsProviderContract(async () => (await setup()).provider);
    if (name === "alerts-mock-plugin")
      test("an unavailable mock service holds without recording an effect", async () => {
        const { folder, provider } = await setup();
        await mkdir(join(folder, "state", "service.lock"));
        const result = await provider.invoke({
          capability: "alerts",
          operation: "send",
          data: {
            alertId: "alert",
            operationId: "operation",
            message: "notice",
          },
          now: "2026-12-12T00:00:00.000Z",
          maxAgeMs: 1000,
        });
        expect(result.kind).toBe("hold");
        expect(await readdir(join(folder, "state"))).toEqual(["service.lock"]);
      });
    test("reconciles after restart and refuses corrupt state", async () => {
      const { folder, values, provider } = await setup();
      const now = "2026-12-12T00:00:00.000Z";
      const send = {
        capability: "alerts" as const,
        operation: "send",
        data: { alertId: "a", operationId: "o", message: "notice" },
        now,
        maxAgeMs: 1000,
      };
      expect((await provider.invoke(send)).kind).toBe("ok");
      const restarted = await createCapabilityPlugins(folder, values, {
        now: () => values.ALERTS_TIME,
      });
      expect(
        (
          await restarted.invoke({
            ...send,
            operation: "observe",
            data: { alertId: "a", operationId: "o" },
          })
        ).kind,
      ).toBe("ok");
      const key =
        name === "alerts-mock-plugin"
          ? "service.log"
          : createHash("sha256").update("o").digest("hex");
      await writeFile(join(folder, "state", key), "{");
      expect((await restarted.invoke(send)).kind).toBe("hold");
      await writeFile(
        join(folder, "state", key),
        `${JSON.stringify({ alertId: "a", operationId: "o", message: 42 })}${name === "alerts-mock-plugin" ? "\n" : ""}`,
      );
      expect(
        (
          await restarted.invoke({
            ...send,
            operation: "observe",
            data: { alertId: "a", operationId: "o" },
          })
        ).kind,
      ).toBe("hold");
    });
    test("a lost response is reconciled without another effect", async () => {
      const { folder, values, provider, entry, original } = await setup(
        (source) =>
          source.replace(
            "  return {\n    ...request,",
            '  if (request.operation === "send") throw new Error("lost response");\n  return {\n    ...request,',
          ),
      );
      const send = {
        capability: "alerts" as const,
        operation: "send",
        data: { alertId: "a", operationId: "o", message: "notice" },
        now: "2026-12-12T00:00:00.000Z",
        maxAgeMs: 1000,
      };
      expect(await provider.invoke(send)).toMatchObject({
        kind: "hold",
        effectMayHaveHappened: true,
      });
      await writeFile(entry, original);
      const restarted = await createCapabilityPlugins(folder, values, {
        now: () => values.ALERTS_TIME,
      });
      expect(
        (
          await restarted.invoke({
            ...send,
            operation: "observe",
            data: { alertId: "a", operationId: "o" },
          })
        ).kind,
      ).toBe("ok");
      expect((await restarted.invoke(send)).kind).toBe("ok");
      expect(await readdir(join(folder, "state"))).toHaveLength(1);
      if (name === "alerts-mock-plugin")
        expect(
          (await readFile(join(folder, "state", "service.log"), "utf8"))
            .trimEnd()
            .split("\n"),
        ).toHaveLength(1);
    });
    if (name === "alerts-mock-plugin")
      test("contradictory mock service records hold on observation and send", async () => {
        const { folder, provider } = await setup();
        const first = { alertId: "a", operationId: "o", message: "first" };
        await writeFile(
          join(folder, "state", "service.log"),
          `${JSON.stringify(first)}\n${JSON.stringify({ ...first, message: "different" })}\n`,
        );
        const base = {
          capability: "alerts" as const,
          now: "2026-12-12T00:00:00.000Z",
          maxAgeMs: 1000,
        };
        expect(
          (
            await provider.invoke({
              ...base,
              operation: "observe",
              data: { alertId: "a", operationId: "o" },
            })
          ).kind,
        ).toBe("hold");
        expect(
          (await provider.invoke({ ...base, operation: "send", data: first }))
            .kind,
        ).toBe("hold");
      });
    test("a different message cannot reconcile through the original operation", async () => {
      const { provider } = await setup();
      const alertId = "alert";
      const original = alertOperationId(alertId, alertMessageDigest("first"));
      const different = alertOperationId(alertId, alertMessageDigest("second"));
      const base = {
        capability: "alerts" as const,
        now: "2026-12-12T00:00:00.000Z",
        maxAgeMs: 1000,
      };
      expect(original).not.toBe(different);
      expect(
        (
          await provider.invoke({
            ...base,
            operation: "send",
            data: { alertId, operationId: original, message: "first" },
          })
        ).kind,
      ).toBe("ok");
      expect(
        (
          await provider.invoke({
            ...base,
            operation: "observe",
            data: { alertId, operationId: different },
          })
        ).kind,
      ).toBe("hold");
    });
    test("a timed-out alert remains an uncertain effect", async () => {
      const { provider } = await setup((source) =>
        source.replace(
          "  return {\n    ...request,",
          '  if (request.operation === "send") await new Promise(resolve => setTimeout(resolve, 10000));\n  return {\n    ...request,',
        ),
      );
      const result = await provider.invoke({
        capability: "alerts",
        operation: "send",
        data: { alertId: "timeout", operationId: "timeout", message: "notice" },
        now: "2026-12-12T00:00:00.000Z",
        maxAgeMs: 1000,
      });
      expect(result).toEqual({
        kind: "hold",
        reason: "timeout",
        effectMayHaveHappened: true,
      });
    }, 10000);
    test("concurrent identical sends leave one persisted effect", async () => {
      const { folder, provider } = await setup();
      const request = {
        capability: "alerts" as const,
        operation: "send",
        data: {
          alertId: "parallel",
          operationId: "parallel",
          message: "notice",
        },
        now: "2026-12-12T00:00:00.000Z",
        maxAgeMs: 1000,
      };
      const results = await Promise.all([
        provider.invoke(request),
        provider.invoke(request),
      ]);
      expect(results.some((result) => result.kind === "ok")).toBe(true);
      expect(
        results.every((result) => ["ok", "hold"].includes(result.kind)),
      ).toBe(true);
      expect(await readdir(join(folder, "state"))).toHaveLength(1);
      if (name === "alerts-mock-plugin")
        expect(
          (await readFile(join(folder, "state", "service.log"), "utf8"))
            .trimEnd()
            .split("\n"),
        ).toHaveLength(1);
    });
    test("replaying an identical send does not write the effect again", async () => {
      const { folder, provider } = await setup();
      const request = {
        capability: "alerts" as const,
        operation: "send",
        data: { alertId: "a", operationId: "o", message: "notice" },
        now: "2026-12-12T00:00:00.000Z",
        maxAgeMs: 1000,
      };
      expect((await provider.invoke(request)).kind).toBe("ok");
      const key =
        name === "alerts-mock-plugin"
          ? "service.log"
          : createHash("sha256").update("o").digest("hex");
      const path = join(folder, "state", key);
      await utimes(path, 1, 1);
      expect((await provider.invoke(request)).kind).toBe("ok");
      expect((await stat(path)).mtimeMs).toBe(1000);
    });
    test("startup rejects missing variables and incompatible alert packages", async () => {
      const { folder, values } = await setup();
      await expect(createCapabilityPlugins(folder, {})).rejects.toThrow();
      await writeFile(
        join(folder, "node_modules", name, "package.json"),
        JSON.stringify({
          quatilo: {
            capability: "alerts",
            version: 2,
            variables: ["ALERTS_PATH", "ALERTS_TIME"],
            entry: "index.js",
          },
        }),
      );
      await expect(createCapabilityPlugins(folder, values)).rejects.toThrow();
      await rm(join(folder, "node_modules", name), { recursive: true });
      await expect(createCapabilityPlugins(folder, values)).rejects.toThrow();
    });
  });
}
