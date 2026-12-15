import { tokenProviderContract } from "../src/testing/token-provider.contract.ts";
import { fakeTokenProvider } from "../src/testing/token-provider.fake.ts";

tokenProviderContract(async () => fakeTokenProvider());
