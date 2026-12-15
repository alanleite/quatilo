import { codeHostContract } from "../src/testing/code-host.contract.ts";
import { createFakeCodeHost } from "../src/testing/code-host.fake.ts";

codeHostContract("fake", async () => {
  const { host, control } = createFakeCodeHost("fake-token-value");
  return { host, control, token: "fake-token-value" };
});
