import {
  type CurrentEvent,
  readEvent,
  type ValidationResult,
} from "@quatilo/contracts";
import {
  isFactReadRefused,
  isReaderStopped,
  type FactReadRefused,
  type ReaderStopped,
  readerStopped,
} from "../domain/errors.ts";
import {
  decideFact,
  decideHandlerFailure,
  decideNext,
  isReaderName,
  type StepOutcome,
} from "../domain/reader.ts";
import type { Clock, FactStore } from "../ports.ts";

export type ReaderOptions<E, Tx> = Readonly<{
  /** The reader's name; its position is stored under it. */
  name: string;
  /**
   * Handles one fact. Everything it does through `tx` commits together with
   * the reader's new position, or not at all. When it throws, the reader
   * stops at that fact, unless the transaction lost its connection.
   */
  handle: (
    fact: E,
    tx: Tx,
  ) => Promise<void> | Promise<FactReadRefused | undefined>;
  /** How often to look for new facts when no notification comes. Default 1000. */
  pollIntervalMs?: number;
  /** Validates and converts a stored fact. Default: the contract's `readEvent`. */
  validate?: (input: unknown) => ValidationResult<E>;
}>;

export type Reader = Readonly<{
  /**
   * Handles facts after the stored position until `stop()`, then resolves
   * with nothing; resolves with a `ReaderStopped` on a refused fact or a
   * failed handler.
   */
  run: () => Promise<ReaderStopped | undefined>;
  /** Stops after the current transaction ends. */
  stop: () => Promise<void>;
}>;

/** A named reader of facts, one fact per transaction (research R9). */
export function createReader<Tx, E = CurrentEvent>(
  store: FactStore<Tx>,
  clock: Clock,
  options: ReaderOptions<E, Tx>,
): Reader {
  const { name, handle } = options;
  if (!isReaderName(name)) throw new Error("a reader needs a non-empty name");
  const pollIntervalMs = options.pollIntervalMs ?? 1000;
  const validate =
    options.validate ??
    (readEvent as unknown as (input: unknown) => ValidationResult<E>);

  let started = false;
  let stopped = false;
  let woken = false;
  let waiting: { wakeable: boolean; cancel: AbortController } | undefined;
  let running: Promise<ReaderStopped | undefined> | undefined;

  async function pause(wakeable: boolean): Promise<void> {
    const cancel = new AbortController();
    waiting = { wakeable, cancel };
    try {
      await clock.sleep(pollIntervalMs, cancel.signal);
    } finally {
      waiting = undefined;
    }
  }

  function onWake() {
    woken = true;
    if (waiting?.wakeable) waiting.cancel.abort();
  }

  const keep = <T>(result: T) => ({ commit: true, result });
  const drop = <T>(result: T) => ({ commit: false, result });

  async function step(): Promise<StepOutcome | ReaderStopped> {
    try {
      return await store.transaction<StepOutcome | ReaderStopped>(
        async (tx) => {
          const position = await store.lockPosition(tx, name);
          const decision = decideFact(
            await store.nextFact(tx, position),
            validate,
          );
          if (decision.action === "idle") return keep("idle");
          if (decision.action === "stop")
            return drop(
              readerStopped({
                reason: "refused",
                reader: name,
                fact: decision.at,
                refusal: decision.refusal,
              }),
            );
          try {
            const handled = await handle(decision.fact, tx);
            if (isFactReadRefused(handled))
              return drop(
                readerStopped({
                  reason: "refused",
                  reader: name,
                  fact: handled.fact,
                  refusal: handled.refusal,
                }),
              );
          } catch (error) {
            const looksLikeLostConnection = store.isConnectionLost(error);
            const next = decideHandlerFailure({
              looksLikeLostConnection,
              transactionAlive: looksLikeLostConnection
                ? await store.isAlive(tx)
                : true,
            });
            if (next === "reconnect") return drop("lost");
            return drop(
              readerStopped({
                reason: "handler-failed",
                reader: name,
                fact: decision.at,
                cause: error,
              }),
            );
          }
          try {
            await store.movePosition(tx, name, decision.at.order);
          } catch (error) {
            if (store.isConnectionLost(error)) return drop("lost");
            // A handler that swallowed its own SQL error leaves the
            // transaction unusable: that is the handler's failure.
            return drop(
              readerStopped({
                reason: "handler-failed",
                reader: name,
                fact: decision.at,
                cause: error,
              }),
            );
          }
          return keep("handled");
        },
      );
    } catch (error) {
      // A lost connection is thrown by the store; anything else is a defect.
      if (store.isConnectionLost(error)) return "lost";
      throw error;
    }
  }

  /** Listens for wake-ups; a lost connection is retried after the poll interval. */
  async function listen(): Promise<(() => Promise<void>) | undefined> {
    while (!stopped) {
      try {
        return await store.listen(onWake);
      } catch (error) {
        if (!store.isConnectionLost(error)) throw error;
        await pause(false);
      }
    }
    return undefined;
  }

  async function loop(): Promise<ReaderStopped | undefined> {
    const unlisten = await listen();
    if (!unlisten) return undefined;
    try {
      let next = decideNext({ outcome: "handled", stopped, woken: false });
      while (next.action !== "end") {
        if (next.action === "wait") {
          await pause(next.wakeable);
          if (stopped) break;
        }
        woken = false;
        const outcome = await step();
        if (isReaderStopped(outcome)) return outcome;
        next = decideNext({ outcome, stopped, woken });
      }
      return undefined;
    } finally {
      await unlisten().catch(() => {});
    }
  }

  return {
    run() {
      if (started) throw new Error(`reader "${name}" is already running`);
      started = true;
      running = loop();
      return running;
    },
    async stop() {
      stopped = true;
      waiting?.cancel.abort();
      await running?.catch(() => {});
    },
  };
}
