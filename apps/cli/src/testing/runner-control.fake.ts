import { createFakeLocalControl } from "@quatilo/runner-control/testing";
import type { RunnerControl } from "../ports";

export function createFakeRunnerControl(): RunnerControl {
  const control = createFakeLocalControl();
  return { request: control.request, pid: control.pid, fence: control.fence };
}
