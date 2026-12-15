// The CodeHost contract on the in-memory fake (specs/015-runner-repositories).
import { codeHostSuite } from "../src/testing/code-host.contract.ts";
import { createFakeCodeHost } from "../src/testing/code-host.fake.ts";

codeHostSuite("in-memory fake", async () => createFakeCodeHost());
