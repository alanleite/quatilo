import { authenticationContract } from "../src/testing/authentication.contract.ts";
import { createFakeAuthentication } from "../src/testing/authentication.fake.ts";

authenticationContract("fake", async () => createFakeAuthentication());
