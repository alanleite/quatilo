// The contract every Docker passes; the real one starts a real PostgreSQL.
import { describe, expect, test } from "bun:test";
import type { Docker } from "../ports.ts";

export type DockerHarness = Readonly<{
  docker: Docker;
  /** A Docker whose command is not installed. */
  absent: Docker;
  image: string;
  name: string;
  port: number;
  /** An absolute, private file that holds the password "0" repeated 32 times. */
  passwordFile: string;
  cleanUp: () => Promise<void>;
}>;

export function dockerContract(
  name: string,
  setup: () => Promise<DockerHarness>,
) {
  describe(`Docker contract: ${name}`, () => {
    test("PostgreSQL starts in a named container, becomes ready and is removed", async () => {
      const h = await setup();
      try {
        expect(await h.docker.answers()).toBe(true);
        expect(await h.docker.imagePresent(h.image)).toBe(true);
        expect(await h.docker.imagePresent("quatilo.invalid/none:0")).toBe(
          false,
        );
        expect(await h.docker.containerExists(h.name)).toBe(false);
        expect(await h.docker.containerState(h.name)).toBe("missing");
        for (const passwordFile of [
          "postgres-password",
          `${h.passwordFile},readonly=false`,
        ])
          expect(
            await h.docker.startPostgres({
              name: h.name,
              image: h.image,
              port: h.port,
              passwordFile,
            }),
          ).toBe(false);
        expect(await h.docker.containerExists(h.name)).toBe(false);
        expect(
          await h.docker.startPostgres({
            name: h.name,
            image: h.image,
            port: h.port,
            passwordFile: h.passwordFile,
          }),
        ).toBe(true);
        expect(await h.docker.containerExists(h.name)).toBe(true);
        expect(await h.docker.waitReady(h.name, 60_000)).toBe(true);
        expect(await h.docker.containerState(h.name)).toBe("running");
        const setup = await h.docker.postgresSetup(h.name);
        expect(setup?.passwordFile).toBe(h.passwordFile);
        expect(setup?.image).toBeTruthy();
        expect(await h.docker.postgresSetup(`${h.name}-missing`)).toBeNull();
        expect(await h.docker.stop(h.name)).toBe(true);
        expect(await h.docker.containerState(h.name)).toBe("exited");
        const moved = `${h.name}-moved`;
        expect(await h.docker.rename(h.name, moved)).toBe(true);
        expect(await h.docker.containerExists(h.name)).toBe(false);
        expect(await h.docker.containerExists(moved)).toBe(true);
        expect(await h.docker.rename(`${h.name}-missing`, h.name)).toBe(false);
        expect(await h.docker.rename(moved, h.name)).toBe(true);
        expect(await h.docker.start(h.name)).toBe(true);
        expect(await h.docker.waitReady(h.name, 60_000)).toBe(true);
        expect(await h.docker.containerState(h.name)).toBe("running");
        await h.docker.remove(h.name);
        expect(await h.docker.containerExists(h.name)).toBe(false);
        expect(await h.docker.containerState(h.name)).toBe("missing");
      } finally {
        await h.cleanUp();
      }
    }, 90_000);

    test("the version names the server; a pull downloads only an image that exists", async () => {
      const h = await setup();
      try {
        const version = await h.docker.version();
        expect(version.kind).toBe("answers");
        if (version.kind === "answers")
          expect(version.server).toMatch(/^\d+\.\d+/);
        expect(await h.docker.pull("quatilo.invalid/none:0")).toBe(false);
        expect(await h.docker.imagePresent("quatilo.invalid/none:0")).toBe(
          false,
        );
        expect(await h.docker.pull(h.image)).toBe(true);
        expect(await h.docker.imagePresent(h.image)).toBe(true);
      } finally {
        await h.cleanUp();
      }
    }, 300_000);

    test("a Docker that is not installed says so and pulls nothing", async () => {
      const h = await setup();
      try {
        expect(await h.absent.version()).toEqual({ kind: "missing" });
        expect(await h.absent.pull(h.image)).toBe(false);
      } finally {
        await h.cleanUp();
      }
    });
  });
}
