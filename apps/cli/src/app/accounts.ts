// `quatilo user add` and `quatilo user password`: Studio's own `user-add` and
// `user-password`, with the database and the workspace of the data folder
// `quatilo up` prepared, and standard input passed through.
import { databaseUrl } from "../domain/state.ts";
import type { Files, Processes } from "../ports.ts";
import { program } from "./runtime.ts";

export async function accountCommand(
  ports: Readonly<{
    files: Files;
    processes: Processes;
    report: (line: string) => void;
  }>,
  input: Readonly<{
    repository: string;
    bundled: boolean;
    data: string;
    command: "user-add" | "user-password";
    username: string;
  }>,
): Promise<number> {
  const state = await ports.files.readState(input.data);
  if (state === null) {
    ports.report(`no quatilo up state in ${input.data}; run quatilo up first`);
    return 2;
  }
  return ports.processes.run(
    [
      ...program(input.repository, "studio", input.bundled),
      input.command,
      input.username,
      "--workspace",
      state.workspace,
    ],
    { DATABASE_URL: databaseUrl(state, "studio") },
    "inherit",
  );
}
