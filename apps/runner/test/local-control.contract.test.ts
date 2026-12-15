import { localControlContract } from "../src/testing/local-control.contract";
import { createFakeLocalControl } from "../src/testing/local-control.fake";

localControlContract("fake", async () => ({
  path: "/runner/control",
  control: createFakeLocalControl(),
}));
