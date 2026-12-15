// The file library and a version's files in words (specs/070-studio-web-parity):
// sizes, and each library history entry with the flow, step and version it
// happened in, named from the artifact's flow runs when they hold it.
import type { FlowRun, Library } from "./api.ts";
import { moment } from "./artifacts.ts";

/** A size as people read it: `812 B`, `4.2 KB`, `3.1 MB`. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const actions: Readonly<Record<string, string>> = {
  attached: "attached",
  considered: "considered",
  disregarded: "disregarded",
  added: "added",
};

/** One library history entry: `ana attached brief.pdf · Idea › Shape, version 2 · 2026-12-14 10:12 UTC`. */
export function historyText(
  entry: Library["history"][number],
  files: Library["files"],
  flowRuns: readonly FlowRun[],
): string {
  const name = files.find((file) => file.id === entry.file)?.name ?? "a file";
  const action = actions[entry.action] ?? entry.action;
  const run =
    entry.flowRun === null || entry.flowRun === undefined
      ? null
      : (flowRuns.find((r) => r.id === entry.flowRun) ?? undefined);
  const step =
    run && typeof entry.stepIndex === "number"
      ? run.steps[entry.stepIndex]
      : undefined;
  const version =
    typeof entry.version === "number" ? `, version ${entry.version}` : "";
  const where =
    run === null
      ? ""
      : run === undefined
        ? ` · in a flow run${version}`
        : ` · ${run.flow.name} › ${step?.name ?? "a step"}${version}`;
  const origin = entry.round
    ? `Round ${entry.round}`
    : (entry.person ?? "Unknown origin");
  return `${origin} ${action} ${name}${where} · ${moment(entry.at)} UTC`;
}
