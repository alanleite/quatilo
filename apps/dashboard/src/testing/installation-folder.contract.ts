// The contract every InstallationFolder passes: the adapter over a real
// folder with loopback services, and the fake.
import { afterAll, describe, expect, test } from "bun:test";
import type { FolderFiles } from "../domain/installation.ts";
import type { Read } from "../domain/rows.ts";
import type { InstallationFolder } from "../ports.ts";

export type Places = Readonly<{
  folder: string;
  workspace: string;
  web: string;
  studio: string;
}>;

export type InstallationFolderSetup = (
  build: (places: Places) => FolderFiles,
  answers: Readonly<{ web: number; studio: number }>,
) => Promise<InstallationFolder>;

const data = <T>(read: Read<T>): T => {
  if (!read.ok)
    throw new Error(`expected data, got ${JSON.stringify(read.problem)}`);
  return read.data;
};

const commit = (digit: string) => digit.repeat(40);

/** A version 1 installation with two staged versions, an upgrade journal, a forced one, a backup and three plugins. */
export const sampleFolder = (places: Places): FolderFiles => ({
  folder: places.folder,
  installation: JSON.stringify({
    version: 1,
    repository: "alanleite/quatilo",
    workspace: places.workspace,
    credentials: "/credentials",
    manager: "systemd",
    services: [
      { program: "studio", unit: "quatilo-abc-studio.service" },
      { program: "dashboard", unit: "quatilo-abc-dashboard.service" },
    ],
    studioUrl: places.studio,
    healthUrls: [places.web],
    extraPaths: [],
  }),
  current: `${commit("b")}-1111`,
  versions: [
    {
      name: `${commit("a")}-0000`,
      release: JSON.stringify({
        commit: commit("a"),
        timestamp: "2026-12-14T09:00:00Z",
      }),
    },
    {
      name: `${commit("b")}-1111`,
      release: JSON.stringify({
        commit: commit("b"),
        timestamp: "2026-12-15T09:00:00Z",
      }),
    },
  ],
  journal: {
    text: JSON.stringify({
      version: 1,
      previous: {
        path: `/data/versions/${commit("a")}-0000`,
        schema: "x",
        commit: commit("a"),
      },
      candidate: {
        path: `/data/versions/${commit("b")}-1111`,
        schema: "x",
        commit: commit("b"),
      },
      forceUpgrade: false,
      forceRollback: false,
      fenceToken: "f".repeat(64),
      phase: "healthy",
    }),
    changedAt: "2026-12-15T10:00:00.000Z",
  },
  history: [
    {
      text: JSON.stringify({
        version: 1,
        previous: { path: "/p", schema: "x", commit: commit("9") },
        candidate: { path: "/c", schema: "x", commit: commit("a") },
        forceUpgrade: true,
        forceRollback: false,
        fenceToken: "e".repeat(64),
        phase: "restored",
      }),
      changedAt: "2026-12-14T10:00:00.000Z",
    },
  ],
  backups: [
    { name: "backup-x1", bytes: 12, createdAt: "2026-12-15T09:59:00.000Z" },
  ],
  plugins: {
    version: 1,
    plugins: [
      {
        capability: "flags",
        package: "flags-disk",
        version: 1,
        variables: ["FLAGS_DIR"],
        timeoutMs: 5000,
      },
      {
        capability: "metrics",
        package: "metrics-disk",
        version: 1,
        variables: [],
        timeoutMs: 5000,
      },
      {
        capability: "alerts",
        package: "alerts-missing",
        version: 1,
        variables: [],
        timeoutMs: 5000,
      },
    ],
  },
  pluginsProblem: null,
  packages: {
    "flags-disk": {
      name: "flags-disk",
      version: "1.2.0",
      quatilo: { capability: "flags", version: 1 },
    },
    "metrics-disk": {
      name: "metrics-disk",
      version: "0.3.0",
      quatilo: { capability: "experiments", version: 1 },
    },
  },
});

export function installationFolderSuite(
  name: string,
  setup: InstallationFolderSetup,
  dispose: () => Promise<void> = async () => {},
) {
  describe(`installation folder contract: ${name}`, () => {
    afterAll(dispose);

    test("reads the settings, versions, upgrades, backups, plugins and health of an installation", async () => {
      const folder = await setup(sampleFolder, { web: 200, studio: 401 });
      const read = data(await folder.read());
      expect(read.settingsProblem).toBeNull();
      expect(read.settings?.services.map((s) => s.program)).toEqual([
        "studio",
        "dashboard",
      ]);
      expect(
        read.versions.map((v) => [
          v.commit?.slice(0, 1),
          v.timestamp,
          v.current,
        ]),
      ).toEqual([
        ["b", "2026-12-15T09:00:00Z", true],
        ["a", "2026-12-14T09:00:00Z", false],
      ]);
      expect(read.journal).toMatchObject({
        phase: "healthy",
        previous: commit("a"),
        candidate: commit("b"),
        changedAt: "2026-12-15T10:00:00.000Z",
      });
      expect(read.history.map((h) => [h.phase, h.forceUpgrade])).toEqual([
        ["restored", true],
      ]);
      expect(read.backups).toEqual([
        { name: "backup-x1", bytes: 12, createdAt: "2026-12-15T09:59:00.000Z" },
      ]);
      expect(
        read.plugins.map((p) => [p.capability, p.installed, p.problem]),
      ).toEqual([
        ["flags", "1.2.0", null],
        ["metrics", "0.3.0", "the package declares capability experiments"],
        ["alerts", null, "not installed in the workspace's node_modules"],
      ]);
      expect(read.health.map((h) => [h.expect, h.status, h.ok])).toEqual([
        ["2xx", 200, true],
        ["401", 401, true],
      ]);
      expect(JSON.stringify(read)).not.toContain("f".repeat(64));
    });

    test("a service that answers otherwise is unhealthy", async () => {
      const folder = await setup(sampleFolder, { web: 500, studio: 200 });
      expect(data(await folder.read()).health.map((h) => h.ok)).toEqual([
        false,
        false,
      ]);
    });

    test("a folder without installation.json says so and probes nothing", async () => {
      const folder = await setup(
        (places) => ({ ...sampleFolder(places), installation: null }),
        { web: 200, studio: 401 },
      );
      const read = data(await folder.read());
      expect(read.settingsProblem).toContain("not an installation");
      expect(read.health).toEqual([]);
      expect(read.plugins).toEqual([]);
    });
  });
}
