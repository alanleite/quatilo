import { createPostgresArtifactEvents } from "../../src/adapters/postgres-artifact-events.ts";
import { createPostgresStudioStore } from "../../src/adapters/postgres-studio-store.ts";
import { artifactEventsContract } from "../../src/testing/artifact-events.contract.ts";
import { pool, recreate, urlAs } from "./setup.ts";

const studio = pool(urlAs("studio"));
artifactEventsContract("PostgreSQL", async () => {
  await recreate();
  return {
    events: createPostgresArtifactEvents(studio),
    transaction: createPostgresStudioStore(studio).transaction,
  };
});
