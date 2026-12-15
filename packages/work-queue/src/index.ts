// The public entry of @quatilo/work-queue. A component composes it with its
// own pool: enqueueWork(postgresWorkStore(sql), tx, items), and the Runner's
// claimWork, renewWork and finishWork.
export { isLostConnection } from "./adapters/postgres-errors.ts";
export {
  postgresWorkStore,
  workChannel,
} from "./adapters/postgres-work-store.ts";
export { type Claim, claimWork } from "./app/claim.ts";
export { enqueueWork } from "./app/enqueue.ts";
export { type Finish, finishWork } from "./app/finish.ts";
export { type Renewal, renewWork } from "./app/renew.ts";
export {
  type EnqueueRefusal,
  isWorkRefused,
  type WorkRefused,
} from "./domain/errors.ts";
export type { WrittenWork } from "./domain/items.ts";
export type {
  AttemptEnd,
  AttemptEnding,
  ClaimedItem,
  ExpiredAttempt,
  ItemState,
} from "./domain/lease.ts";
export type { WorkStore } from "./ports.ts";
