import {
  type ExecutionsRead,
  type LaunchesRead,
  maskedExecutions,
  maskedLaunches,
} from "../domain/launches.ts";
import { ok, type Read } from "../domain/rows.ts";
import type { DevDatabase } from "../ports.ts";

/** The executions and the facts about them, masked. */
export const readExecutions =
  (db: DevDatabase) => async (): Promise<Read<ExecutionsRead>> => {
    const read = await db.executions();
    return read.ok ? ok(maskedExecutions(read.data)) : read;
  };

/** The launches, their facts and the decisions asked, masked. */
export const readLaunches =
  (db: DevDatabase) => async (): Promise<Read<LaunchesRead>> => {
    const read = await db.launches();
    return read.ok ? ok(maskedLaunches(read.data)) : read;
  };
