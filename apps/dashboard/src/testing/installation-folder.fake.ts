// An installation folder in memory: the files a test gives, read as the
// adapter reads them, with each health address answering a given status.
import {
  type FolderFiles,
  healthCheckOf,
  healthTargetsOf,
  installationOf,
  settingsOf,
} from "../domain/installation.ts";
import { ok } from "../domain/rows.ts";
import type { InstallationFolder } from "../ports.ts";

export function createFakeInstallationFolder(
  files: FolderFiles,
  statuses: Readonly<Record<string, number | null>> = {},
): InstallationFolder {
  return {
    read: async () => {
      const workspace = settingsOf(files.installation)?.workspace ?? null;
      const info = installationOf(
        workspace === null ? { ...files, plugins: null, packages: {} } : files,
      );
      return ok({
        ...info,
        health: healthTargetsOf(info.settings).map((target) => {
          const status = statuses[target.address] ?? null;
          return healthCheckOf(
            target,
            status,
            status === null ? "no answer" : null,
          );
        }),
      });
    },
  };
}
