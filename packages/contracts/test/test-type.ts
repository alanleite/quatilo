import { z } from "zod";
import {
  type Converter,
  defineEventType,
  type EventTypeDefinition,
} from "../src/domain/define";
import { ids, type RawEvent } from "./fixtures";

/**
 * A test-only fact with three versions, used to prove conversion. It lives
 * outside `src/`, so it can never reach the production registry (FR-013).
 *
 * - v1: `{ name }`
 * - v2: `{ name, count }`, where `count` starts at 0
 * - v3: `{ title, count }`, where `name` is renamed to `title`
 */
export const sampleVersions = [
  { version: 1, payload: z.strictObject({ name: z.string().min(1) }) },
  {
    version: 2,
    payload: z.strictObject({
      name: z.string().min(1),
      count: z.int().nonnegative(),
    }),
  },
  {
    version: 3,
    payload: z.strictObject({
      title: z.string().min(1),
      count: z.int().nonnegative(),
    }),
  },
] as const;

export const sampleConverters: Record<number, Converter> = {
  1: (payload: { name: string }) => ({ name: payload.name, count: 0 }),
  2: (payload: { name: string; count: number }) => ({
    title: payload.name,
    count: payload.count,
  }),
};

export function sampleType(
  converters: Record<number, Converter> = sampleConverters,
  versions: EventTypeDefinition["versions"] = sampleVersions,
): EventTypeDefinition {
  return defineEventType({
    type: "sample.recorded",
    kind: "fact",
    owners: ["runner"],
    envelope: { requires: ["flowRun"] },
    versions,
    converters,
  });
}

const payloads: Record<number, Record<string, unknown>> = {
  1: { name: "first" },
  2: { name: "first", count: 4 },
  3: { title: "first", count: 4 },
};

/** A valid read-form sample event of the given version. */
export function sampleRead(version: 1 | 2 | 3): RawEvent {
  return {
    order: 5,
    id: ids.sample,
    type: "sample.recorded",
    version,
    time: "2026-12-03T09:30:00+01:00",
    producer: "runner",
    actor: { kind: "agent-session", id: "session-9" },
    artifact: "spec-3",
    artifactVersion: "spec-3@1",
    flowRun: "flow-run-2",
    causedBy: ids.sessionRun,
    payload: { ...payloads[version] },
  };
}
