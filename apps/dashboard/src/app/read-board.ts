import { type Board, buildBoard } from "../domain/board.ts";
import {
  type ContentView,
  contentView,
  isContentHash,
} from "../domain/content.ts";
import {
  contentReadLimit,
  type FactFilter,
  failed,
  ok,
  type Read,
} from "../domain/rows.ts";
import type { DevDatabase } from "../ports.ts";

/** Reads every part of the board; a part that fails leaves the others shown. */
export const readBoard =
  (ports: Readonly<{ db: DevDatabase }>) =>
  async (filter: FactFilter): Promise<Board> => {
    const status = await ports.db.status();
    if (!status.ok)
      return buildBoard({
        status,
        facts: failed(status.problem),
        queue: failed(status.problem),
        contents: failed(status.problem),
        readers: failed(status.problem),
      });
    const [facts, queue, contents, readers] = await Promise.all([
      ports.db.facts(filter),
      ports.db.queue(),
      ports.db.contents(),
      ports.db.readers(),
    ]);
    return buildBoard({ status, facts, queue, contents, readers });
  };

/**
 * The board again only when the database changed since `lastStamp`: a stream
 * calls it often and sends only the boards it gets.
 */
export const nextBoard =
  (ports: Readonly<{ db: DevDatabase }>) =>
  async (
    filter: FactFilter,
    lastStamp: string | null,
  ): Promise<Readonly<{ stamp: string; board: Board | null }>> => {
    const stamp = await ports.db.stamp();
    if (stamp === lastStamp) return { stamp, board: null };
    return { stamp, board: await readBoard(ports)(filter) };
  };

/** Reads one content to show it; refuses a malformed hash without asking the database. */
export const readContent =
  (ports: Readonly<{ db: DevDatabase }>) =>
  async (hash: string, path: string | null): Promise<Read<ContentView>> => {
    if (!isContentHash(hash))
      return failed({
        kind: "error",
        code: null,
        message: "not a content hash: sha256: and 64 hexadecimal characters",
      });
    const read = await ports.db.content(hash, contentReadLimit);
    return read.ok ? ok(contentView(read.data, path)) : read;
  };
