// The upgrade step that moves an installation's PostgreSQL superuser password
// out of the container's environment: it saves the password in the private
// file and recreates the container on the same volume to read it from there.
// The earlier container waits under another name until the new one is ready,
// and comes back if the new one does not start.
import type { Docker, Files } from "../ports.ts";

export type PasswordFileResult =
  | "kept"
  | "adopted"
  | "missing"
  | "restored"
  | "unrecovered";

export async function adoptPasswordFile(
  ports: Readonly<{
    docker: Pick<
      Docker,
      | "postgresSetup"
      | "startPostgres"
      | "waitReady"
      | "stop"
      | "start"
      | "rename"
      | "remove"
      | "containerState"
    >;
    files: Pick<Files, "kind" | "writeSecret">;
  }>,
  input: Readonly<{
    name: string;
    port: number;
    passwordFile: string;
    password: string;
  }>,
): Promise<PasswordFileResult> {
  const { docker, files } = ports;
  const previous = `${input.name}-legacy`;
  const setup = await docker.postgresSetup(input.name);
  if (!setup) return "missing";
  if (setup.passwordFile === input.passwordFile) {
    if ((await files.kind(input.passwordFile)) !== "file")
      await files.writeSecret(input.passwordFile, input.password);
    if ((await docker.containerState(previous)) !== "missing")
      await docker.remove(previous);
    return "kept";
  }
  await files.writeSecret(input.passwordFile, input.password);
  const restart = async () =>
    (await docker.start(input.name)) &&
    (await docker.waitReady(input.name, 60_000))
      ? ("restored" as const)
      : ("unrecovered" as const);
  if (!(await docker.stop(input.name))) return await restart();
  if (!(await docker.rename(input.name, previous))) return await restart();
  if (
    (await docker.startPostgres({
      name: input.name,
      image: setup.image,
      port: input.port,
      passwordFile: input.passwordFile,
      persistent: true,
    })) &&
    (await docker.waitReady(input.name, 60_000))
  ) {
    await docker.remove(previous);
    return "adopted";
  }
  await docker.remove(input.name);
  return (await docker.rename(previous, input.name)) &&
    (await docker.start(input.name)) &&
    (await docker.waitReady(input.name, 60_000))
    ? "restored"
    : "unrecovered";
}
