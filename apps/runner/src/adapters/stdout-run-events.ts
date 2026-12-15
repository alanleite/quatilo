// Run events as JSON lines on standard output (research R11). Writes are
// chained, so events emitted at once come out whole and in order.
import { eventLine } from "../domain/events.ts";
import type { RunEvents } from "../ports.ts";

export function createStdoutRunEvents(): RunEvents {
  let last: Promise<unknown> = Promise.resolve();
  return {
    emit: (event) => {
      const line = eventLine(event);
      const write = last.then(() => Bun.write(Bun.stdout, line));
      last = write.catch(() => undefined);
      return write.then(() => undefined);
    },
  };
}
