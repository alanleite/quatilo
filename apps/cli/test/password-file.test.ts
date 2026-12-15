// The upgrade step that moves PostgreSQL's superuser password to its file,
// on the fakes.
import { describe, expect, test } from "bun:test";
import { adoptPasswordFile } from "../src/app/password-file.ts";
import { createFakeDocker } from "../src/testing/docker.fake.ts";
import { createFakeFiles } from "../src/testing/files.fake.ts";

const name = "quatilo-up-0123456789ab";
const image = "sha256:".padEnd(71, "a");
const input = {
  name,
  port: 55433,
  passwordFile: "/data/postgres-password",
  password: "f".repeat(32),
};

/** A Docker with the container an earlier version made: password in its environment, no file. */
function earlier() {
  const fake = createFakeDocker([image]);
  fake.state.containers.add(name);
  fake.state.volumes.add(name);
  fake.state.containerImages.set(name, image);
  return fake;
}

describe("moving PostgreSQL's password to its file during an upgrade", () => {
  test("an earlier container is recreated on its volume and image to read the private file, and the earlier one is removed", async () => {
    const fake = earlier();
    const files = createFakeFiles(["/data"]);
    expect(
      await adoptPasswordFile(
        { docker: fake.docker, files: files.files },
        input,
      ),
    ).toBe("adopted");
    expect(files.written.get("/data/postgres-password")).toBe(input.password);
    expect(fake.state.passwordFiles.get(name)).toBe("/data/postgres-password");
    expect(fake.state.containerImages.get(name)).toBe(image);
    expect(fake.state.volumes.has(name)).toBe(true);
    expect([...fake.state.containers]).toEqual([name]);
    expect(await fake.docker.containerState(name)).toBe("running");
  });

  test("a container that already reads the file is kept; a missing file and a leftover earlier container are repaired", async () => {
    const fake = createFakeDocker([image]);
    expect(
      await fake.docker.startPostgres({
        name,
        image,
        port: input.port,
        passwordFile: input.passwordFile,
      }),
    ).toBe(true);
    fake.state.containers.add(`${name}-legacy`);
    fake.state.stopped.add(`${name}-legacy`);
    const files = createFakeFiles(["/data"]);
    expect(
      await adoptPasswordFile(
        { docker: fake.docker, files: files.files },
        input,
      ),
    ).toBe("kept");
    expect(files.written.get("/data/postgres-password")).toBe(input.password);
    expect([...fake.state.containers]).toEqual([name]);
  });

  test("when the new container does not start, the earlier one comes back under its name and the step reports it", async () => {
    const fake = earlier();
    const files = createFakeFiles(["/data"]);
    const docker = { ...fake.docker, startPostgres: async () => false };
    expect(await adoptPasswordFile({ docker, files: files.files }, input)).toBe(
      "restored",
    );
    expect([...fake.state.containers]).toEqual([name]);
    expect(fake.state.passwordFiles.has(name)).toBe(false);
    expect(await fake.docker.containerState(name)).toBe("running");
    expect(fake.state.volumes.has(name)).toBe(true);
  });

  test("a container Docker cannot stop or rename is started again unchanged", async () => {
    for (const failing of ["stop", "rename"] as const) {
      const fake = earlier();
      const files = createFakeFiles(["/data"]);
      const docker = { ...fake.docker, [failing]: async () => false };
      expect(
        await adoptPasswordFile({ docker, files: files.files }, input),
      ).toBe("restored");
      expect([...fake.state.containers]).toEqual([name]);
      expect(await fake.docker.containerState(name)).toBe("running");
    }
  });

  test("a restore that fails too is reported as unrecovered, and a container Docker cannot describe as missing", async () => {
    const fake = earlier();
    const files = createFakeFiles(["/data"]);
    const docker = {
      ...fake.docker,
      startPostgres: async () => false,
      start: async () => false,
    };
    expect(await adoptPasswordFile({ docker, files: files.files }, input)).toBe(
      "unrecovered",
    );
    expect(
      await adoptPasswordFile(
        { docker: createFakeDocker().docker, files: files.files },
        input,
      ),
    ).toBe("missing");
  });
});
