import type { RunnerControl } from "../ports";

export async function holdRunner(
  control: RunnerControl,
  input: Readonly<{ path: string; token: string; pid: number }>,
  wait: () => Promise<boolean>,
): Promise<
  | Readonly<{ kind: "held" }>
  | Readonly<{ kind: "unsupported" }>
  | Readonly<{ kind: "blocked"; reason: string }>
> {
  if ((await control.request(input.path, "probe")) !== "ready")
    return { kind: "unsupported" };
  if ((await control.pid(input.path)) !== input.pid)
    return {
      kind: "blocked",
      reason: "Runner control does not match the supervised process",
    };
  const initial = await control.request(input.path, "status");
  if (initial === "unavailable") return { kind: "unsupported" };
  if (
    initial === "drained" &&
    (await control.fence(input.path, {
      action: "check",
      token: input.token,
    })) === "held" &&
    (await control.pid(input.path)) === input.pid
  )
    return { kind: "held" };
  if (initial !== "active")
    return { kind: "blocked", reason: "runner state is not active" };
  const acquired = await control.fence(input.path, {
    action: "acquire",
    token: input.token,
  });
  if (
    acquired !== "held" &&
    (await control.fence(input.path, {
      action: "check",
      token: input.token,
    })) !== "held"
  )
    return { kind: "blocked", reason: "runner fence could not be acquired" };
  const fenced = await control.request(input.path, "status");
  if (fenced === "fenced")
    return { kind: "blocked", reason: "runner restarted while draining" };
  if (fenced !== "active")
    return { kind: "blocked", reason: "runner status is unavailable" };
  if ((await control.pid(input.path)) !== input.pid)
    return { kind: "blocked", reason: "runner restarted while draining" };
  if ((await control.request(input.path, "hold")) !== "draining")
    return { kind: "blocked", reason: "runner hold was not acknowledged" };
  for (;;) {
    const status = await control.request(input.path, "status");
    if (status === "drained")
      return (await control.pid(input.path)) === input.pid
        ? { kind: "held" }
        : { kind: "blocked", reason: "runner restarted while draining" };
    if (status === "fenced")
      return { kind: "blocked", reason: "runner restarted while draining" };
    if (status !== "active")
      return { kind: "blocked", reason: "runner status is unavailable" };
    if (!(await wait()))
      return { kind: "blocked", reason: "runner drain timed out" };
  }
}
