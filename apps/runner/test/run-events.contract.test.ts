// The fake run events pass the same contract suite as standard output.
import { runEventsSuite } from "../src/testing/run-events.contract.ts";
import { createFakeRunEvents } from "../src/testing/run-events.fake.ts";

runEventsSuite("fake", () => ({
  emitAll: async (events, concurrent) => {
    const fake = createFakeRunEvents();
    if (concurrent) await Promise.all(events.map((e) => fake.events.emit(e)));
    else for (const e of events) await fake.events.emit(e);
    return fake.lines();
  },
}));
