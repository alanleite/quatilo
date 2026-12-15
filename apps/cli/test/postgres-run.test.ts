import { expect, test } from "bun:test";
import { postgresRunArguments, postgresSetupOf } from "../src/domain/state.ts";

const input = {
  name: "quatilo-up-0123456789ab",
  image: "postgres:17.6",
  port: 55433,
  passwordFile: "/home/ana/.quatilo/postgres-password",
  persistent: true,
};

test("the PostgreSQL container names its password file, mounted read only, and no argument carries a password", () => {
  const args = postgresRunArguments(input);
  expect(args).toEqual([
    "run",
    "--detach",
    "--name",
    "quatilo-up-0123456789ab",
    "--restart",
    "unless-stopped",
    "--env",
    "POSTGRES_USER=quatilo",
    "--env",
    "POSTGRES_PASSWORD_FILE=/run/secrets/postgres-password",
    "--env",
    "POSTGRES_DB=quatilo",
    "--mount",
    "type=bind,source=/home/ana/.quatilo/postgres-password,target=/run/secrets/postgres-password,readonly",
    "--publish",
    "127.0.0.1:55433:5432",
    "--volume",
    "quatilo-up-0123456789ab:/var/lib/postgresql/data",
    "postgres:17.6",
  ]);
  expect(args?.some((arg) => arg.startsWith("POSTGRES_PASSWORD="))).toBe(false);
});

test("a password file a bind mount cannot name safely starts nothing", () => {
  for (const passwordFile of [
    "postgres-password",
    "/data/a,readonly=false",
    '/data/"quoted"',
    "/data/line\nbreak",
  ])
    expect(postgresRunArguments({ ...input, passwordFile })).toBeNull();
});

test("docker inspect shows whether a container reads its password from the read-only file", () => {
  const container = (env: string[], rw = false) => [
    {
      Image: "sha256:abc",
      Config: { Env: env },
      Mounts: [
        {
          Type: "bind",
          Source: "/data/postgres-password",
          Destination: "/run/secrets/postgres-password",
          RW: rw,
        },
        {
          Type: "volume",
          Source: "/var/lib/docker/volumes/q/_data",
          Destination: "/var/lib/postgresql/data",
          RW: true,
        },
      ],
    },
  ];
  const file = ["POSTGRES_PASSWORD_FILE=/run/secrets/postgres-password"];
  expect(postgresSetupOf(container(file))).toEqual({
    image: "sha256:abc",
    passwordFile: "/data/postgres-password",
  });
  for (const earlier of [
    container(["POSTGRES_PASSWORD=secret"]),
    container([...file, "POSTGRES_PASSWORD=secret"]),
    container(file, true),
    [{ Image: "sha256:abc", Config: { Env: null }, Mounts: null }],
  ])
    expect(postgresSetupOf(earlier)).toEqual({
      image: "sha256:abc",
      passwordFile: null,
    });
  expect(postgresSetupOf([])).toBeNull();
  expect(postgresSetupOf("not json")).toBeNull();
});
