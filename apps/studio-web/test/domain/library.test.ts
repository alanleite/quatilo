import { expect, test } from "bun:test";
import type { FlowRun } from "../../src/domain/api.ts";
import { fileSize, historyText } from "../../src/domain/library.ts";

const runs: readonly FlowRun[] = [
  {
    id: "run-1",
    ordinal: 1,
    flow: { id: "idea", name: "Idea", version: 1 },
    state: "running",
    startedBy: "ana",
    startedAt: "2026-12-10T10:00:00.000Z",
    finishedAt: null,
    steps: [
      { id: "register", name: "Register", state: "finished", version: 1 },
      { id: "frame", name: "Frame", state: "open", version: 2 },
    ],
  },
];
const files = [
  {
    id: "f1",
    name: "brief.pdf",
    mediaType: "application/pdf",
    size: 2048,
    considered: true,
  },
];

test("sizes read in bytes, kilobytes or megabytes", () => {
  expect(fileSize(812)).toBe("812 B");
  expect(fileSize(4300)).toBe("4.2 KB");
  expect(fileSize(3_250_000)).toBe("3.1 MB");
});

test("a history entry names the person, the file, the flow, the step, the version and the time", () => {
  const at = "2026-12-14T10:12:30.000Z";
  expect(
    historyText(
      {
        file: "f1",
        person: "ana",
        action: "attached",
        at,
        flowRun: "run-1",
        stepIndex: 1,
        version: 2,
      },
      files,
      runs,
    ),
  ).toBe(
    "ana attached brief.pdf · Idea › Frame, version 2 · 2026-12-14 10:12 UTC",
  );
  expect(
    historyText(
      { file: "f1", person: "bea", action: "disregarded", at, flowRun: null },
      files,
      runs,
    ),
  ).toBe("bea disregarded brief.pdf · 2026-12-14 10:12 UTC");
  expect(
    historyText(
      {
        file: "gone",
        person: "bea",
        action: "considered",
        at,
        flowRun: "other",
        stepIndex: 9,
        version: 1,
      },
      files,
      runs,
    ),
  ).toBe(
    "bea considered a file · in a flow run, version 1 · 2026-12-14 10:12 UTC",
  );
  expect(
    historyText(
      {
        file: "f1",
        person: "ana",
        action: "attached",
        at,
        flowRun: "run-1",
        stepIndex: 7,
      },
      files,
      runs,
    ),
  ).toBe("ana attached brief.pdf · Idea › a step · 2026-12-14 10:12 UTC");
});
