// The Orchestrator's facts and work items in the written form
// (specs/016-orchestrator/contracts/facts.md, contracts/session.md). The
// contract validates them again when they are written.
import type { Refusal } from "@quatilo/contracts";
import type { ExecutionRun } from "./run.ts";

export type Event = Readonly<Record<string, unknown>>;

export const orchestratorActor = {
  kind: "component",
  id: "orchestrator",
} as const;

/** One event with the run's envelope. */
export function eventOf(
  run: ExecutionRun,
  input: Readonly<{
    id: string;
    type: string;
    time: string;
    causedBy?: string | null;
    payload: Readonly<Record<string, unknown>>;
  }>,
): Event {
  return {
    id: input.id,
    type: input.type,
    version: 1,
    time: input.time,
    producer: "orchestrator",
    actor: orchestratorActor,
    artifact: run.artifact,
    flowRun: run.flowRun,
    ...(input.causedBy ? { causedBy: input.causedBy } : {}),
    payload: input.payload,
  };
}

/** A fact of the run, its payload naming the run. */
export const runFact = (
  run: ExecutionRun,
  type: string,
  at: Readonly<{ id: string; time: string; causedBy?: string | null }>,
  payload: Readonly<Record<string, unknown>>,
): Event =>
  eventOf(run, {
    ...at,
    type,
    payload: { executionRun: run.id, ...payload },
  });
export type FactReadRefused = Readonly<{
  kind: "fact-read-refused";
  fact: Readonly<{
    order: number;
    id?: string;
    type?: string;
    version?: number;
  }>;
  refusal: Refusal;
}>;

export const isFactReadRefused = (value: unknown): value is FactReadRefused =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "fact-read-refused";
