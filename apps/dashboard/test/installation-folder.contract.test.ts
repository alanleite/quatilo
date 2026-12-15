import { installationFolderSuite } from "../src/testing/installation-folder.contract.ts";
import { createFakeInstallationFolder } from "../src/testing/installation-folder.fake.ts";

installationFolderSuite("fake", async (build, answers) => {
  const places = {
    folder: "/data",
    workspace: "/workspace",
    web: "http://127.0.0.1:4320/",
    studio: "http://127.0.0.1:4310",
  };
  return createFakeInstallationFolder(build(places), {
    [places.web]: answers.web,
    [`${places.studio}/catalog`]: answers.studio,
  });
});
