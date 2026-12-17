import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { checkSchemas, exportSchemas } from "../src/app/schemas";
import { productionRegistry, productionTypes } from "../src/domain/production";
import { createRegistry } from "../src/domain/registry";
import { driftReport, renderSchemas } from "../src/domain/schemas";
import { launchFactTypes } from "../src/domain/types/launch-facts";
import { orchestratorFactTypes } from "../src/domain/types/orchestrator-facts";
import { runEventTypes } from "../src/domain/types/run-events";
import { sessionRun } from "../src/domain/types/session-run";
import {
  studioFactTypes,
  versionApproved,
} from "../src/domain/types/studio-facts";
import { fakeSchemaFiles } from "../src/testing/schema-files.fake";

const productionFiles = [
  "artifact-file.added.v1.json",
  "artifact.archived.v1.json",
  "artifact.file-changed.v1.json",
  "artifact.tags-changed.v1.json",
  "artifact.title-changed.v1.json",
  "artifact.unarchived.v1.json",
  "execution-review.wait-changed.v1.json",
  "execution-rollout.wait-changed.v1.json",
  "execution-run.cancelled.v1.json",
  "execution-run.finished.v1.json",
  "execution-run.resolution-rejected.v1.json",
  "execution-run.resolution-requested.v1.json",
  "execution-run.resolved.v1.json",
  "execution-run.restart-requested.v1.json",
  "execution-run.started.v1.json",
  "execution-run.stopped.v1.json",
  "execution-step.ended.v1.json",
  "execution-step.sent-back.v1.json",
  "execution-step.started.v1.json",
  "flow-run.finished.v1.json",
  "flow-run.started.v1.json",
  "launch.action-observed.v1.json",
  "launch.action-requested.v1.json",
  "launch.admission-requested.v1.json",
  "launch.comparison-recorded.v1.json",
  "launch.decision-answered.v1.json",
  "launch.decision-made.v1.json",
  "launch.decision-requested.v1.json",
  "launch.effect-recorded.v1.json",
  "launch.finished.v1.json",
  "launch.observed.v1.json",
  "launch.person-requested.v1.json",
  "launch.progress-changed.v1.json",
  "launch.protection-checked.v1.json",
  "launch.started.v1.json",
  "pull-request.branch-updated.v1.json",
  "pull-request.closed-outside.v1.json",
  "pull-request.closed.v1.json",
  "pull-request.merged.v1.json",
  "round.failed.v1.json",
  "run.attempt-ended.v1.json",
  "run.container-removed.v1.json",
  "run.container-started.v1.json",
  "run.evidence-stored.v1.json",
  "run.finished.v1.json",
  "run.folder-left.v1.json",
  "run.instructions-sent.v1.json",
  "run.model-fallback.v1.json",
  "run.output-collected.v1.json",
  "run.permission-refused.v1.json",
  "run.place-taken.v1.json",
  "run.prepared.v1.json",
  "run.pull-request-ready.v1.json",
  "run.refused.v1.json",
  "run.repositories-prepared.v1.json",
  "run.repository-failed.v1.json",
  "run.repository-pushed.v1.json",
  "run.stopping.v1.json",
  "run.validated.v1.json",
  "run.waiting-for-place.v1.json",
  "session.run.v1.json",
  "step.finished.v1.json",
  "step.reopened.v1.json",
  "version.approval-lost.v1.json",
  "version.approved.v1.json",
  "version.recorded.v1.json",
  "version.revision-requested.v1.json",
];

/** The production registry with one optional field added to version.approved v1. */
function changedRegistry() {
  return createRegistry([
    {
      ...versionApproved,
      versions: [
        {
          version: 1,
          payload: z.strictObject({ note: z.string().optional() }),
        },
      ],
    },
    ...studioFactTypes.filter((t) => t.type !== "version.approved"),
    sessionRun,
    ...runEventTypes,
    ...orchestratorFactTypes,
    ...launchFactTypes,
  ]);
}

/** A folder with the current production schemas exported. */
function exported() {
  const files = fakeSchemaFiles();
  exportSchemas(files, productionRegistry);
  return files;
}

function contentsOf(files: ReturnType<typeof fakeSchemaFiles>) {
  return Object.fromEntries(
    files.list().map((name) => [name, files.read(name)]),
  );
}

describe("export (US3 scenario 1, SC-003, SC-006)", () => {
  test("two exports produce identical files, one per production type and version", () => {
    const files = fakeSchemaFiles();
    expect(exportSchemas(files, productionRegistry)).toEqual({
      written: productionFiles,
      removed: [],
    });
    const first = contentsOf(files);
    expect(Object.keys(first)).toEqual(productionFiles);
    exportSchemas(files, productionRegistry);
    expect(contentsOf(files)).toEqual(first);
  });

  test("rendering is deterministic", () => {
    expect(renderSchemas(productionRegistry)).toEqual(
      renderSchemas(productionRegistry),
    );
    expect([...renderSchemas(productionRegistry).keys()]).toEqual(
      productionFiles,
    );
  });

  test("each file is two-space JSON with a final newline (FR-015)", () => {
    for (const content of renderSchemas(productionRegistry).values())
      expect(content).toBe(`${JSON.stringify(JSON.parse(content), null, 2)}\n`);
  });

  test("each file describes the full read form of its type and version (FR-015)", () => {
    const rendered = renderSchemas(productionRegistry);
    const expectations = [
      {
        file: "version.approved.v1.json",
        type: "version.approved",
        required: ["artifact", "artifactVersion", "flowRun"],
        payload: ["step", "number", "roles", "counts", "snapshot", "selection"],
        owners: ["studio"],
      },
      {
        file: "session.run.v1.json",
        type: "session.run",
        required: ["flowRun"],
        payload: ["session", "versions", "input", "code", "readCode"],
        owners: ["studio", "orchestrator"],
      },
    ];
    for (const expected of expectations) {
      const schema = JSON.parse(rendered.get(expected.file) ?? "null");
      expect(schema.$schema).toBe(
        "https://json-schema.org/draft/2020-12/schema",
      );
      expect(schema.title).toBe(`${expected.type} v1`);
      expect(schema.additionalProperties).toBe(false);
      expect(schema.required).toEqual([
        "order",
        "id",
        "type",
        "version",
        "time",
        "producer",
        "actor",
        ...expected.required,
        "payload",
      ]);
      expect(Object.keys(schema.properties)).toEqual([
        "order",
        "id",
        "type",
        "version",
        "time",
        "producer",
        "actor",
        "artifact",
        "artifactVersion",
        "flowRun",
        "causedBy",
        "payload",
      ]);
      expect(schema.properties.type.const).toBe(expected.type);
      expect(schema.properties.version.const).toBe(1);
      const producer = schema.properties.producer;
      expect(
        producer.const === undefined ? producer.enum : [producer.const],
      ).toEqual(expected.owners);
      expect(schema.properties.payload.additionalProperties).toBe(false);
      expect(Object.keys(schema.properties.payload.properties)).toEqual(
        expected.payload,
      );
    }
    const approved = JSON.parse(rendered.get("version.approved.v1.json") ?? "");
    expect(approved.properties.actor.properties.kind.const).toBe("person");
  });

  test("the production registry lists exactly the production types", () => {
    expect(productionTypes.map((definition) => definition.type)).toEqual([
      ...studioFactTypes.map((definition) => definition.type),
      "session.run",
      ...runEventTypes.map((definition) => definition.type),
      ...orchestratorFactTypes.map((definition) => definition.type),
      ...launchFactTypes.map((definition) => definition.type),
    ]);
  });
});

describe("drift check (US3 scenarios 2 to 4 and 6, SC-004)", () => {
  test("a current folder passes", () => {
    const diff = checkSchemas(exported(), productionRegistry);
    expect(diff).toEqual({
      changed: [],
      missing: [],
      extra: [],
      expected: productionFiles.length,
    });
    expect(driftReport(diff, "schemas")).toEqual([]);
  });

  test("a changed file fails and is named", () => {
    const files = exported();
    files.write("session.run.v1.json", "{}\n");
    const report = driftReport(
      checkSchemas(files, productionRegistry),
      "schemas",
    );
    expect(report).toContain("  changed: session.run.v1.json");
    expect(report.join("\n")).toContain("bun run contracts:export");
  });

  test("a deleted file fails and is named", () => {
    const files = exported();
    files.remove("version.approved.v1.json");
    const report = driftReport(
      checkSchemas(files, productionRegistry),
      "schemas",
    );
    expect(report).toContain("  missing: version.approved.v1.json");
  });

  test("an extra file fails and is named, and the export leaves unrelated files alone", () => {
    const files = exported();
    files.write("notes.json", "{}\n");
    files.write("plan.rejected.v1.json", "{}\n");
    const report = driftReport(
      checkSchemas(files, productionRegistry),
      "schemas",
    );
    expect(report).toContain("  extra: notes.json");
    expect(report).toContain("  extra: plan.rejected.v1.json");
    expect(report.join("\n")).toContain("delete any other extra file by hand");
    expect(exportSchemas(files, productionRegistry).removed).toEqual([
      "plan.rejected.v1.json",
    ]);
    expect(files.list()).toEqual([...productionFiles, "notes.json"].toSorted());
  });

  test("a changed version.approved v1 contract is reported against the exported files", () => {
    expect(checkSchemas(exported(), changedRegistry())).toEqual({
      changed: ["version.approved.v1.json"],
      missing: [],
      extra: [],
      expected: productionFiles.length,
    });
  });

  test("an exported version may change: exporting again makes the check pass", () => {
    const files = exported();
    exportSchemas(files, changedRegistry());
    expect(checkSchemas(files, changedRegistry())).toEqual({
      changed: [],
      missing: [],
      extra: [],
      expected: productionFiles.length,
    });
  });

  test("an empty folder reports every file as missing", () => {
    expect(checkSchemas(fakeSchemaFiles(), productionRegistry)).toEqual({
      changed: [],
      missing: productionFiles,
      extra: [],
      expected: productionFiles.length,
    });
  });
});
