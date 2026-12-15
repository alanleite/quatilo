import { z } from "zod";
import type { Registry } from "./registry";

/** Names of exported schema files: `<type>.v<version>.json`. */
export const schemaFilePattern =
  /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*\.v[1-9][0-9]*\.json$/;

export function schemaFileName(type: string, version: number): string {
  return `${type}.v${version}.json`;
}

function byName(
  [a]: readonly [string, string],
  [b]: readonly [string, string],
) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Renders one JSON Schema per type and version: the read form of the event,
 * envelope and payload, as two-space JSON with a final newline, sorted by
 * file name.
 */
export function renderSchemas(registry: Registry): ReadonlyMap<string, string> {
  const files = [...registry.types.values()].flatMap((registered) =>
    [...registered.versions.values()].map((entry): [string, string] => {
      const schema = z.toJSONSchema(entry.event.read, {
        target: "draft-2020-12",
      });
      return [
        schemaFileName(registered.type, entry.version),
        `${JSON.stringify(schema, null, 2)}\n`,
      ];
    }),
  );
  return new Map(files.toSorted(byName));
}

export interface SchemaDiff {
  changed: string[];
  missing: string[];
  extra: string[];
}

/**
 * Compares rendered schemas with the files present: every file name, sorted,
 * with its content when it is one of the expected files.
 */
export function diffSchemas(
  expected: ReadonlyMap<string, string>,
  present: ReadonlyMap<string, string | undefined>,
): SchemaDiff {
  const names = [...expected.keys()];
  return {
    changed: names.filter(
      (name) => present.has(name) && present.get(name) !== expected.get(name),
    ),
    missing: names.filter((name) => !present.has(name)),
    extra: [...present.keys()].filter((name) => !expected.has(name)),
  };
}

/** What an export does: remove stale schema files, then write every expected file. */
export interface ExportPlan {
  remove: string[];
  write: [string, string][];
}

/** Only files named like a schema (`<type>.v<version>.json`) are ever removed. */
export function planExport(
  expected: ReadonlyMap<string, string>,
  presentNames: readonly string[],
): ExportPlan {
  return {
    remove: presentNames.filter(
      (name) => schemaFilePattern.test(name) && !expected.has(name),
    ),
    write: [...expected.entries()],
  };
}

/** The lines the drift check prints when the exported schemas are out of date. */
export function driftReport(diff: SchemaDiff, dir: string): string[] {
  const lines = [
    ...diff.changed.map((name) => `changed: ${name}`),
    ...diff.missing.map((name) => `missing: ${name}`),
    ...diff.extra.map((name) => `extra: ${name}`),
  ];
  if (lines.length === 0) return [];
  return [
    `Exported event schemas in ${dir} are out of date:`,
    ...lines.map((line) => `  ${line}`),
    "Run `bun run contracts:export`, review the changes and commit them.",
    ...(diff.extra.length > 0
      ? [
          "The export removes only stale schema files; delete any other extra file by hand.",
        ]
      : []),
  ];
}
