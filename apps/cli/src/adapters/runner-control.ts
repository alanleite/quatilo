import { createLocalControl } from "@quatilo/runner-control";
import type { RunnerControl } from "../ports";

export function createRunnerControl(): RunnerControl {
  const control = createLocalControl();
  return { request: control.request, pid: control.pid, fence: control.fence };
}
