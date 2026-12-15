import { describe, expect, test } from "bun:test";
import { cancellationFrom } from "../../src/domain/cancellation.ts";
import { neverCancelled } from "../fixtures/requests.ts";

describe("cancellationFrom", () => {
  test("requested and wait follow the signal", async () => {
    const controller = new AbortController();
    const cancellation = cancellationFrom(controller.signal);
    expect(cancellation.requested()).toBe(false);
    controller.abort();
    await cancellation.wait;
    expect(cancellation.requested()).toBe(true);
    expect(cancellation.signal.aborted).toBe(true);
  });

  test("a signal already aborted is already requested", async () => {
    const controller = new AbortController();
    controller.abort();
    const cancellation = cancellationFrom(controller.signal);
    expect(cancellation.requested()).toBe(true);
    await cancellation.wait;
  });

  test("neverCancelled is never requested", () => {
    expect(neverCancelled().requested()).toBe(false);
  });
});
