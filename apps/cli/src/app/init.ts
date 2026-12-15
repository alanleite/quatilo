// `quatilo init <folder>` (specs/094-cli-init): creates <folder>/workspace and
// <folder>/credentials from the default workspace, refusing a folder that
// exists and is not empty, and never replacing a file. With `--demo`
// it also installs the registry's simulated plugins,
// with their state in <folder>/demo-state.
import { initFiles, type Template, usernameOf } from "../domain/init.ts";
import {
  demoFiles,
  demoStateFolder,
  envSafe,
  simulatedNotice,
} from "../domain/simulators.ts";
import type { Files } from "../ports.ts";

const join = (...parts: readonly string[]) =>
  parts.join("/").replace(/\/+/g, "/");

/** Exit code: 0 created, 1 stopped at a file that appeared meanwhile, 2 refused. */
export async function init(
  ports: Readonly<{ files: Files; report: (line: string) => void }>,
  input: Readonly<{
    folder: string;
    template: Template;
    systemUser: string;
    /** With `now`, the time the simulators' state is seeded. */
    demo?: Readonly<{ now: string }>;
  }>,
): Promise<0 | 1 | 2> {
  const { files, report } = ports;
  const workspace = join(input.folder, "workspace");
  const credentials = join(input.folder, "credentials");
  const state = join(input.folder, demoStateFolder);
  const registry = input.template.files.find(
    (file) => file.path === "plugins/plugins.yaml",
  );
  const simulators = input.template.simulators ?? [];
  const problems: string[] = [];
  if (input.demo && (!registry || simulators.length === 0))
    problems.push("this quatilo carries no simulated plugins for --demo");
  if (input.demo && !envSafe(input.folder))
    problems.push(
      '--demo does not support a folder path containing ", $, \\ or a line break',
    );
  const followLinks = !input.demo;
  if ((await files.kind(input.folder, followLinks)) === "file")
    problems.push(`${input.folder} exists and is not a folder`);
  for (const path of input.demo
    ? [workspace, credentials, state]
    : [workspace, credentials]) {
    const kind = await files.kind(path, followLinks);
    if (kind === "file") problems.push(`${path} exists and is not a folder`);
    if (kind === "folder" && ((await files.entries(path)) ?? []).length > 0)
      problems.push(`${path} is not empty; init never adds to it`);
  }
  if (problems.length > 0) {
    for (const problem of problems) report(problem);
    return 2;
  }
  await files.makeFolder(workspace);
  await files.makeFolder(credentials);
  await files.makePrivate(credentials);
  const username = usernameOf(input.systemUser);
  const demo =
    input.demo && registry
      ? demoFiles(registry.content, simulators, input.folder, input.demo.now)
      : { folders: [], files: [] };
  for (const folder of demo.folders)
    await files.makeFolder(join(input.folder, folder));
  for (const file of [...initFiles(input.template, username), ...demo.files]) {
    const path = join(input.folder, file.path);
    if ((await files.createFile(path, file.content)) === "exists") {
      report(
        `${path} appeared while init ran; init stopped there and left what it wrote`,
      );
      return 1;
    }
  }
  report(`Created ${workspace} with a team of ${username}`);
  report(
    `Created ${credentials}; put the provider key files its README.md names there`,
  );
  if (input.demo) {
    report(
      `Installed ${simulators.length} simulated capability plugins in ${workspace}, with their state in ${state}`,
    );
    report(simulatedNotice);
  }
  report(
    `Then run quatilo up in ${input.folder}; it creates the account of ${username} and shows its password once`,
  );
  return 0;
}
