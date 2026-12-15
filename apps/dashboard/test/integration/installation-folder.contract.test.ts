// The adapter over a real folder in the temporary directory, with two
// loopback servers answering as Studio web and Studio.
import {
  mkdir,
  mkdtemp,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { expect, test } from "bun:test";
import { dirname, join } from "node:path";
import { installationFolder } from "../../src/adapters/installation-folder.ts";
import { installationFolderSuite } from "../../src/testing/installation-folder.contract.ts";

const roots: string[] = [];
const servers: ReturnType<typeof Bun.serve>[] = [];

const write = async (
  path: string,
  text: string | Uint8Array,
  time?: string,
) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  if (time) await utimes(path, new Date(time), new Date(time));
};

installationFolderSuite(
  "adapter",
  async (build, answers) => {
    const root = await mkdtemp(join(tmpdir(), "q-dashboard-installation-"));
    roots.push(root);
    const serve = (status: number) => {
      const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: () => new Response(null, { status }),
      });
      servers.push(server);
      return `http://127.0.0.1:${server.port}`;
    };
    const places = {
      folder: join(root, "data"),
      workspace: join(root, "workspace"),
      web: `${serve(answers.web)}/`,
      studio: serve(answers.studio),
    };
    const files = build(places);
    await mkdir(places.folder, { recursive: true, mode: 0o700 });
    await write(
      join(places.folder, "state.json"),
      '{"passwords":{"superuser":"never-read"}}',
    );
    if (files.installation !== null)
      await write(join(places.folder, "installation.json"), files.installation);
    for (const version of files.versions)
      await write(
        join(places.folder, "versions", version.name, ".quatilo/release.json"),
        version.release ?? "",
      );
    if (files.current)
      await symlink(
        join(places.folder, "versions", files.current),
        join(places.folder, "current"),
      );
    if (files.journal)
      await write(
        join(places.folder, "upgrade-journal.json"),
        files.journal.text,
        files.journal.changedAt,
      );
    for (const [index, entry] of files.history.entries())
      await write(
        join(
          places.folder,
          "upgrade-history",
          `entry-${index}`,
          "journal.json",
        ),
        entry.text,
        entry.changedAt,
      );
    for (const backup of files.backups)
      await write(
        join(places.folder, backup.name, "database.dump"),
        new Uint8Array(backup.bytes),
        backup.createdAt,
      );
    if (files.plugins !== null)
      await write(
        join(places.workspace, "plugins/plugins.yaml"),
        JSON.stringify(files.plugins),
      );
    for (const [name, manifest] of Object.entries(files.packages))
      await write(
        join(places.workspace, "node_modules", name, "package.json"),
        JSON.stringify(manifest),
      );
    return installationFolder(places.folder);
  },
  async () => {
    for (const server of servers) server.stop(true);
    await Promise.all(
      roots.map((root) => rm(root, { recursive: true, force: true })),
    );
  },
);

test("the adapter refuses links, oversized files and a current outside versions, and then probes nothing", async () => {
  const root = await mkdtemp(join(tmpdir(), "q-dashboard-unsafe-"));
  const folder = join(root, "data");
  const outside = join(root, "outside");
  let probed = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => {
      probed += 1;
      return new Response(null, { status: 200 });
    },
  });
  try {
    await write(
      join(outside, "installation.json"),
      JSON.stringify({
        version: 1,
        services: [{ program: "studio", unit: "s" }],
        studioUrl: `http://127.0.0.1:${server.port}`,
        healthUrls: [`http://127.0.0.1:${server.port}/`],
      }),
    );
    await mkdir(folder, { recursive: true });
    await symlink(
      join(outside, "installation.json"),
      join(folder, "installation.json"),
    );
    await write(
      join(folder, "upgrade-journal.json"),
      `{"phase":"healthy","pad":"${"x".repeat(1024 * 1024)}"}`,
    );
    await write(
      join(outside, "v", ".quatilo/release.json"),
      '{"commit":"abc"}',
    );
    await mkdir(join(folder, "versions"), { recursive: true });
    await symlink(join(outside, "v"), join(folder, "current"));
    const read = await installationFolder(folder).read();
    if (!read.ok) throw new Error("expected a read");
    expect(read.data.settingsProblem).toContain("not an installation");
    expect(read.data.journal).toBeNull();
    expect(read.data.versions.some((v) => v.current)).toBe(false);
    expect(read.data.health).toEqual([]);
    expect(probed).toBe(0);
  } finally {
    server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});
