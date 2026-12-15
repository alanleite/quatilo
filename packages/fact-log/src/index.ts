// The public entry of @quatilo/fact-log. A component composes it with its own
// pool: writeFacts(postgresFactStore(sql), tx, events) and
// createReader(postgresFactStore(sql), systemClock, options).
export { factsChannel, postgresFactStore } from "./adapters/postgres-store.ts";
export { systemClock } from "./adapters/system-clock.ts";
export { createReader, type Reader, type ReaderOptions } from "./app/reader.ts";
export { readFacts } from "./app/read-facts.ts";
export { writeFacts } from "./app/write.ts";
export {
  type FactWriteRefused,
  type FactReadRefused,
  isFactReadRefused,
  isFactWriteRefused,
  isReaderStopped,
  type ReaderStopped,
  type StoppedAt,
  type WriteRefusal,
} from "./domain/errors.ts";
export type { StoredFact } from "./domain/reader.ts";
export type { Appended, AppendResult, WrittenFact } from "./domain/write.ts";
export type { Clock, FactStore } from "./ports.ts";
