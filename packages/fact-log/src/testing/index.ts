// Test support for components that use the fact log: fakes of its ports and
// the contract suites their adapters pass.
export { type ClockHarness, clockSuite } from "./clock.contract.ts";
export { createFakeClock, type FakeClock } from "./clock.fake.ts";
export {
  type FactStoreHarness,
  factStoreSuite,
} from "./fact-store.contract.ts";
export {
  createFakeFactStore,
  type FakeFactStore,
  type FakeTx,
} from "./fact-store.fake.ts";
export { type RawEvent, sessionRun, versionApproved } from "./fixtures.ts";
export { allFacts } from "./read-facts.ts";
