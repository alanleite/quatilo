// Run events as the Runner's facts in PostgreSQL (spec 005, FR-018), for the
// run of one work item, echoed to another RunEvents such as standard output.
// Each fact is written in its own transaction, in the order emitted, with a
// transaction-local statement and lock timeout of `timeoutMs`, so PostgreSQL
// itself ends a write that waits too long and its connection goes back to the
// pool. A wall-clock bound of the same length covers what the server cannot
// end, such as waiting for a pool connection or an answer on a stalled
// connection (T064). A fact that cannot be written is reported and never
// holds the run, or the events after it, back.
import {
  type FactStore,
  isFactWriteRefused,
  writeFacts,
} from "@quatilo/fact-log";
import type { TransactionSql } from "postgres";
import type { RunEvent } from "../domain/events.ts";
import { type ItemRef, runEventFact } from "../domain/facts.ts";
import type { RunEvents } from "../ports.ts";

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

export function createPostgresRunEvents(
  input: Readonly<{
    facts: FactStore<TransactionSql>;
    item: ItemRef;
    /** The name of this Runner, the actor of every fact. */
    recorder: string;
    echo: RunEvents;
    report: (message: string) => void;
    timeoutMs?: number;
  }>,
): RunEvents {
  const timeoutMs = input.timeoutMs ?? 5000;
  const bound = Math.max(1, Math.round(timeoutMs));
  let last: Promise<unknown> = Promise.resolve();
  const write = async (event: RunEvent): Promise<void> => {
    const fact = runEventFact(event, input.item, input.recorder);
    if (fact === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), timeoutMs);
    });
    try {
      const written = await Promise.race([
        input.facts.transaction(async (tx) => {
          await tx.unsafe(`set local statement_timeout = ${bound}`);
          await tx.unsafe(`set local lock_timeout = ${bound}`);
          const result = await writeFacts(input.facts, tx, [fact]);
          return { commit: !isFactWriteRefused(result), result };
        }),
        late,
      ]);
      if (written === "late")
        input.report(`the fact ${event.type} took longer than ${timeoutMs} ms`);
      else if (isFactWriteRefused(written))
        input.report(
          `the fact ${event.type} was refused: ${JSON.stringify(written.refusal)}`,
        );
    } catch (error) {
      input.report(
        `the fact ${event.type} was not written: ${reasonOf(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    emit: async (event) => {
      await input.echo.emit(event);
      const next = last.then(() => write(event));
      last = next;
      await next;
    },
  };
}
