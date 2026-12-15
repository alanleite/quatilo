import { describe, expect, test } from "bun:test";
import { readEvent, validateEventForWrite } from "../src/index";
import { ids, type RawEvent, without } from "./fixtures";

const generated: RawEvent = {
  id: ids.sample,
  type: "artifact-file.added",
  version: 1,
  time: "2026-12-14T12:00:00Z",
  producer: "studio",
  actor: { kind: "component", id: "studio" },
  artifact: "artifact-1",
  artifactVersion: "flow-run-1/plan/1",
  flowRun: "flow-run-1",
  payload: {
    file: ids.sample,
    name: "report.pdf",
    step: "plan",
    round: ids.sample,
  },
};

describe("library file facts", () => {
  test("accepts a generated file with or without a current version", () => {
    expect(validateEventForWrite(generated).ok).toBe(true);
    expect(
      validateEventForWrite(without(generated, "artifactVersion")).ok,
    ).toBe(true);
    expect(readEvent({ order: 1, ...generated }).ok).toBe(true);
  });

  test("requires the file, round, step, artifact, flow run and component actor", () => {
    for (const field of ["file", "name", "step", "round"]) {
      const payload = { ...(generated.payload as RawEvent) };
      delete payload[field];
      expect(validateEventForWrite({ ...generated, payload }).ok).toBe(false);
    }
    for (const field of ["artifact", "flowRun"])
      expect(validateEventForWrite(without(generated, field)).ok).toBe(false);
    expect(
      validateEventForWrite({
        ...generated,
        actor: { kind: "person", id: "ana" },
      }).ok,
    ).toBe(false);
    expect(
      validateEventForWrite({
        ...generated,
        payload: { ...(generated.payload as RawEvent), round: "bad" },
      }).ok,
    ).toBe(false);
  });

  test("still reads historical person file changes", () => {
    expect(
      readEvent({
        order: 1,
        ...without(without(generated, "flowRun"), "artifactVersion"),
        type: "artifact.file-changed",
        actor: { kind: "person", id: "ana" },
        payload: { file: ids.sample, name: "report.pdf", action: "attached" },
      }).ok,
    ).toBe(true);
  });
});
