// The Repositories contract on the in-memory fake (specs/015-runner-repositories).
import { repositoriesSuite } from "../src/testing/repositories.contract.ts";
import { createFakeRepositories } from "../src/testing/repositories.fake.ts";

repositoriesSuite("in-memory fake", async () => createFakeRepositories());
