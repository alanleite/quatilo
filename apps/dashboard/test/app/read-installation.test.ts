import { expect, test } from "bun:test";
import { readInstallation } from "../../src/app/read-installation.ts";
import { sampleFolder } from "../../src/testing/installation-folder.contract.ts";
import { createFakeInstallationFolder } from "../../src/testing/installation-folder.fake.ts";

test("without a data folder there is no installation to read", async () => {
  expect(await readInstallation(null)()).toEqual({ ok: true, data: null });
});

test("reads the installation it was given", async () => {
  const folder = createFakeInstallationFolder(
    sampleFolder({
      folder: "/data",
      workspace: "/w",
      web: "http://127.0.0.1:1/",
      studio: "http://127.0.0.1:2",
    }),
  );
  const read = await readInstallation(folder)();
  expect(read.ok && read.data?.versions.length).toBe(2);
});
