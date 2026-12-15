import { expect, test } from "bun:test";
import { sendEvents } from "../../src/adapters/stream-events.ts";

test("a revocation between events stops the rest of the batch", async () => {
  let valid = true;
  const received: number[] = [];
  expect(
    await sendEvents(
      [1, 2, 3],
      async () => valid,
      (event) => {
        received.push(event);
        valid = false;
      },
    ),
  ).toBe(false);
  expect(received).toEqual([1]);
});
