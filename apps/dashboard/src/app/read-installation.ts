import type { InstallationRead } from "../domain/installation.ts";
import { ok, type Read } from "../domain/rows.ts";
import type { InstallationFolder } from "../ports.ts";

/**
 * The installation the dashboard was started for, or null when it was given
 * no data folder (`DASHBOARD_DATA`), as when it follows a development
 * database.
 */
export const readInstallation =
  (folder: InstallationFolder | null) =>
  async (): Promise<Read<InstallationRead | null>> =>
    folder === null ? ok(null) : folder.read();
