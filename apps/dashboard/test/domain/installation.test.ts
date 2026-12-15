import { expect, test } from "bun:test";
import {
  healthTargetsOf,
  installationOf,
  isLoopbackHttp,
  isPackageName,
  pluginsOf,
  upgradeHistoryOf,
} from "../../src/domain/installation.ts";
import { sampleFolder } from "../../src/testing/installation-folder.contract.ts";

const places = {
  folder: "/data",
  workspace: "/workspace",
  web: "http://127.0.0.1:4320/",
  studio: "http://127.0.0.1:4310",
};

test("probes only loopback HTTP addresses", () => {
  expect(isLoopbackHttp("http://127.0.0.1:4320/")).toBe(true);
  expect(isLoopbackHttp("http://[::1]:4320/")).toBe(true);
  expect(isLoopbackHttp("http://192.168.1.10:4320/")).toBe(false);
  expect(isLoopbackHttp("https://127.0.0.1/")).toBe(false);
  expect(isLoopbackHttp("not a url")).toBe(false);
  const info = installationOf({
    ...sampleFolder(places),
    installation: JSON.stringify({
      version: 1,
      services: [{ program: "studio", unit: "s" }],
      studioUrl: "http://10.0.0.1:4310",
      healthUrls: ["http://127.0.0.1:1/", "http://example.com/"],
    }),
  });
  expect(healthTargetsOf(info.settings).map((t) => t.address)).toEqual([
    "http://127.0.0.1:1/",
  ]);
});

test("tells the installation's history newest first from versions, journals and backups", () => {
  const history = upgradeHistoryOf(installationOf(sampleFolder(places)));
  expect(history.map((e) => [e.kind, e.title, e.tone])).toEqual([
    ["journal", "Upgrade aaaaaaa → bbbbbbb: healthy", "ok"],
    ["backup", "Database backup before migrating", "info"],
    ["version", "Version bbbbbbb released", "ok"],
    ["forced", "Upgrade 9999999 → aaaaaaa: restored", "warn"],
    ["version", "Version aaaaaaa released", "info"],
  ]);
});

test("a journal stuck while migrating reads as needing operator recovery's attention", () => {
  const files = sampleFolder(places);
  const journal = files.journal;
  if (!journal) throw new Error("sample changed");
  const info = installationOf({
    ...files,
    journal: {
      ...journal,
      text: journal.text.replace('"healthy"', '"migrating"'),
    },
  });
  expect(upgradeHistoryOf(info)[0]).toMatchObject({
    kind: "journal",
    tone: "bad",
  });
});

test("never keeps the fence token and masks secret-like text", () => {
  const info = installationOf({
    ...sampleFolder(places),
    pluginsProblem: "token=abcd1234efgh",
  });
  const text = JSON.stringify(info);
  expect(text).not.toContain("f".repeat(64));
  expect(text).not.toContain("abcd1234efgh");
});

test("a plugin package name cannot step outside node_modules", () => {
  for (const name of ["metrics-disk", "@quatilo/deploy-plugin", "a.b_c-1"])
    expect(isPackageName(name)).toBe(true);
  for (const name of [
    "..",
    ".",
    "@x/..",
    "@../x",
    ".hidden",
    "a/b",
    "a\\b",
    "@x/y/z",
    "../x",
    "",
  ])
    expect(isPackageName(name)).toBe(false);
  expect(
    pluginsOf(
      { plugins: [{ capability: "flags", package: "..", version: 1 }] },
      {},
    )[0]?.problem,
  ).toBe("not a package name");
});
