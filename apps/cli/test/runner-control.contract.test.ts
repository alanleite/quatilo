import { createFakeLocalControl } from "@quatilo/runner-control/testing";
import { runnerControlContract } from "../src/testing/runner-control.contract";
import { createFakeRunnerControl } from "../src/testing/runner-control.fake";

runnerControlContract("fake", async () => ({
  path: "/runner/control",
  client: createFakeRunnerControl(),
  server: createFakeLocalControl(),
}));
