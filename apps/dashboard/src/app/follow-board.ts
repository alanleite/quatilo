import { heartbeatMs } from "../domain/live.ts";
import type { FactFilter } from "../domain/rows.ts";
import type { DevDatabase } from "../ports.ts";
import { nextBoard } from "./read-board.ts";

/** How often the stream asks whether the database changed. */
export const pollMs = 500;

export type FollowPorts = Readonly<{
  db: DevDatabase;
  /** Milliseconds of the server's clock. */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}>;

export type FollowControl = Readonly<{
  /** False once the browser went away. */
  open: () => boolean;
}>;

/**
 * The Server-Sent Events frames of one open page: the board on connect and
 * after every change, and a `heartbeat` event, which an EventSource can see,
 * whenever nothing was sent for a heartbeat. It is lazy: the caller pulls a
 * frame only once the last one was written, so a slow page gets the newest
 * board when it catches up, not a queue of old ones.
 */
export const followBoard = (ports: FollowPorts) =>
  async function* (
    filter: FactFilter,
    control: FollowControl,
  ): AsyncGenerator<string> {
    const next = nextBoard(ports);
    yield "retry: 1000\n\n";
    let last: string | null = null;
    let quietSince = ports.now();
    while (control.open()) {
      const { stamp, board } = await next(filter, last);
      if (board !== null) {
        last = stamp;
        quietSince = ports.now();
        yield `event: board\ndata: ${JSON.stringify(board)}\n\n`;
      } else if (ports.now() - quietSince >= heartbeatMs) {
        quietSince = ports.now();
        yield `event: heartbeat\ndata: ${new Date(quietSince).toISOString()}\n\n`;
      }
      await ports.sleep(pollMs);
    }
  };
