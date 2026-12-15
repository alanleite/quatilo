// The contract every Containers implementation passes: Docker and the fake.
import { afterEach, describe, expect, test } from "bun:test";
import type { ContainerSpec } from "../domain/container-spec.ts";
import type { Containers } from "../ports.ts";

export type ContainersHarness = Readonly<{
  containers: Containers;
  /** A present image. */
  image: string;
  /** An image that is not on the machine. */
  missingImage: string;
  /** A spec whose container keeps running, named uniquely for this test. */
  spec: (overrides?: Partial<ContainerSpec>) => ContainerSpec;
}>;

export function containersSuite(
  name: string,
  setup: () => Promise<ContainersHarness>,
) {
  describe(`containers contract: ${name}`, () => {
    const created: { containers: Containers; name: string }[] = [];
    const track = (h: ContainersHarness, spec: ContainerSpec) => {
      created.push({ containers: h.containers, name: spec.name });
      return spec;
    };
    afterEach(async () => {
      for (const c of created.splice(0)) await c.containers.remove(c.name);
    });

    test("a missing image is reported and never pulled", async () => {
      const h = await setup();
      expect(await h.containers.imageExists(h.missingImage)).toBe("missing");
      const spec = track(h, h.spec({ image: h.missingImage }));
      expect((await h.containers.start(spec)).kind).toBe("start-failed");
      expect(await h.containers.imageExists(h.missingImage)).toBe("missing");
      expect(await h.containers.list(spec.name)).toEqual([]);
    });

    test("a started container runs with the spec's options on loopback", async () => {
      const h = await setup();
      expect(await h.containers.imageExists(h.image)).toBe("present");
      const spec = track(h, h.spec());
      const started = await h.containers.start(spec);
      expect(started.kind).toBe("started");
      if (started.kind === "started")
        expect(started.endpoint).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(await h.containers.state(spec.name)).toEqual({
        kind: "running",
        oomKilled: false,
      });
      const options = await h.containers.options(spec.name);
      expect(options).not.toBe("unknown");
      if (options === "unknown") return;
      expect(options.readOnlyRoot).toBe(true);
      expect(options.capDrop).toEqual(["ALL"]);
      expect(options.noNewPrivileges).toBe(true);
      expect(options.memoryBytes).toBe(spec.memoryMiB * 1024 * 1024);
      expect(options.memorySwapBytes).toBe(spec.memoryMiB * 1024 * 1024);
      expect(options.nanoCpus).toBe(Math.round(spec.cpus * 1e9));
      expect(options.pidsLimit).toBe(spec.processLimit);
      expect(options.tmpfs).toEqual([...spec.tmpfs].toSorted());
      expect(options.mounts).toEqual(
        spec.mounts
          .map((m) => ({ target: m.target, readOnly: m.readOnly }))
          .toSorted((a, b) => a.target.localeCompare(b.target)),
      );
      expect(options.portHosts.length).toBeGreaterThan(0);
      expect(options.portHosts.every((host) => host === "127.0.0.1")).toBe(
        true,
      );
      expect(options.labels).toMatchObject(spec.labels);
      expect(options.user).toBe(spec.user);
    });

    test("a removed container is gone from the listing", async () => {
      const h = await setup();
      const spec = track(h, h.spec());
      await h.containers.start(spec);
      expect(await h.containers.list(spec.name)).toEqual([spec.name]);
      expect(await h.containers.remove(spec.name)).toBe("removed");
      expect(await h.containers.list(spec.name)).toEqual([]);
      expect(await h.containers.state(spec.name)).toEqual({ kind: "missing" });
      expect(await h.containers.remove(spec.name)).toBe("removed");
    });

    test("only the declared preview bindings are added to the loopback control port", async () => {
      const h = await setup();
      const host = "127.0.0.1";
      const spec = track(h, h.spec({ preview: { host, ports: [3000, 5173] } }));
      expect(await h.containers.start(spec)).toMatchObject({
        kind: "started",
        endpoint: expect.stringMatching(/^http:\/\/127\.0\.0\.1:[1-9]\d*$/),
      });
      expect(await h.containers.options(spec.name)).toMatchObject({
        portHosts: [host, host, host],
      });
    });

    test("lists by labels only the containers carrying every one of them (spec 006)", async () => {
      const h = await setup();
      const mark = `lbl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const serve = track(
        h,
        h.spec({ labels: { "test.mark": mark, "test.command": "serve" } }),
      );
      const step = track(
        h,
        h.spec({ labels: { "test.mark": mark, "test.command": "run-step" } }),
      );
      await h.containers.start(serve);
      await h.containers.start(step);
      expect(
        await h.containers.listLabelled({
          "test.mark": mark,
          "test.command": "serve",
        }),
      ).toEqual([serve.name]);
      expect(
        [
          ...((await h.containers.listLabelled({
            "test.mark": mark,
          })) as readonly string[]),
        ].toSorted(),
      ).toEqual([serve.name, step.name].toSorted());
      expect(
        await h.containers.listLabelled({ "test.mark": `${mark}-none` }),
      ).toEqual([]);
    });

    test("a name never used lists nothing", async () => {
      const h = await setup();
      expect(await h.containers.list(h.spec().name)).toEqual([]);
    });

    test("a container whose process ends is reported exited with its code", async () => {
      const h = await setup();
      const spec = track(h, h.spec({ command: ["--version"] }));
      await h.containers.start(spec);
      const deadline = Date.now() + 15_000;
      let state = await h.containers.state(spec.name);
      while (state.kind === "running" && Date.now() < deadline) {
        await Bun.sleep(200);
        state = await h.containers.state(spec.name);
      }
      expect(state).toEqual({ kind: "exited", oomKilled: false });
    });
  });
}
