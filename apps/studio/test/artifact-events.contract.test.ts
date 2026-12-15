import { artifactEventsContract } from "../src/testing/artifact-events.contract.ts";
import { createFakeArtifactEvents } from "../src/testing/artifact-events.fake.ts";
import { createFakeDatabase } from "../src/testing/fake-database.ts";

artifactEventsContract("fake", async () => {
  const db = createFakeDatabase();
  return { events: createFakeArtifactEvents(db), transaction: db.transaction };
});
