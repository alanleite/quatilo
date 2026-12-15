import { logFilesContract } from "../src/testing/log-files.contract.ts";
import { createFakeLogFiles } from "../src/testing/log-files.fake.ts";

logFilesContract("fake", async () => {
  const { logs, texts } = createFakeLogFiles();
  const path = "/install/studio.out.log";
  return {
    logs,
    path,
    async write(text) {
      texts.set(path, text);
    },
    async read(suffix) {
      return texts.get(`${path}${suffix}`);
    },
    async cleanup() {},
  };
});
