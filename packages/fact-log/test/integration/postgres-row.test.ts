import { describe, expect, test } from "bun:test";
import { readEvent } from "@quatilo/contracts";
import {
  type FactRow,
  fromRow,
  toRow,
} from "../../src/adapters/postgres-row.ts";
import { versionApproved } from "../../src/testing/fixtures.ts";

describe("event to row", () => {
  test("splits the actor and stores absent optional fields as null", () => {
    const event = versionApproved();
    expect(toRow(event)).toEqual({
      id: event.id as string,
      type: "version.approved",
      version: 1,
      time: "2026-12-03T12:00:00Z",
      producer: "studio",
      actor_kind: "person",
      actor_id: "person-ana",
      artifact: "plan-42",
      artifact_version: "flow-run-7/plan/3",
      flow_run: "flow-run-7",
      caused_by: null,
      payload: {
        step: "plan",
        number: 3,
        roles: ["engineering"],
        counts: true,
        snapshot: {},
      },
    });
  });
});

describe("row to read form", () => {
  const row: FactRow = {
    order_number: "42",
    id: "0193a1f0-0000-7000-8000-000000000001",
    type: "version.approved",
    version: 1,
    time: "2026-12-03T15:00:05.123456Z",
    producer: "studio",
    actor_kind: "person",
    actor_id: "person-ana",
    artifact: "plan-42",
    artifact_version: "flow-run-7/plan/3",
    flow_run: "flow-run-7",
    caused_by: null,
    payload: {
      step: "plan",
      number: 3,
      roles: ["engineering"],
      counts: true,
      snapshot: {},
    },
  };

  test("turns the bigint string into the order and leaves null columns out", () => {
    const event = fromRow(row);
    expect(event).toEqual({
      order: 42,
      id: row.id,
      type: "version.approved",
      version: 1,
      time: "2026-12-03T15:00:05.123456Z",
      producer: "studio",
      actor: { kind: "person", id: "person-ana" },
      artifact: "plan-42",
      artifactVersion: "flow-run-7/plan/3",
      flowRun: "flow-run-7",
      payload: {
        step: "plan",
        number: 3,
        roles: ["engineering"],
        counts: true,
        snapshot: {},
      },
    });
    expect("causedBy" in event).toBe(false);
  });

  test("the read form passes the contract", () => {
    const result = readEvent(fromRow(row));
    expect(result.ok).toBe(true);
  });

  test("an order beyond the safe integers is refused by the contract", () => {
    const result = readEvent(
      fromRow({ ...row, order_number: "9007199254740993" }),
    );
    expect(result.ok).toBe(false);
  });
});
