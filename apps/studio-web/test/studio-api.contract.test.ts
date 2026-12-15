import { describe } from "bun:test";
import {
  previewFile,
  studioApiContract,
} from "../src/testing/studio-api.contract.ts";
import { createFakeStudioApi } from "../src/testing/studio-api.fake.ts";

describe("StudioApi on the fake", () => {
  let previewRun: string | null = null;
  studioApiContract(
    async () => {
      previewRun = null;
      return createFakeStudioApi({
        versionFiles: (flowRun, step, version) =>
          flowRun === previewRun && step === "ask" && version === 1
            ? { [previewFile.path]: previewFile.text }
            : {},
      });
    },
    async (flowRun) => {
      previewRun = flowRun;
    },
  );
});
