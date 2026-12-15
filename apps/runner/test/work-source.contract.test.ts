// The fake work source passes the same contract suite as the local files and
// the PostgreSQL queue.
import { workSourceSuite } from "../src/testing/work-source.contract.ts";
import { createFakeWorkSource } from "../src/testing/work-source.fake.ts";

workSourceSuite("fake, as a queue", async ({ step }) => {
  const fake = createFakeWorkSource({
    steps: [
      step === null
        ? null
        : JSON.stringify({ runId: "item-1", attempt: 1, ...step }),
    ],
  });
  return { source: fake.source, results: async () => fake.results() };
});

workSourceSuite("fake, as a local file", async ({ step }) => {
  const fake = createFakeWorkSource({
    step:
      step === null
        ? null
        : JSON.stringify({ runId: "run-7f3a", attempt: 1, ...step }),
  });
  return { source: fake.source, results: async () => fake.results() };
});
