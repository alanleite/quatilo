import type { Registry } from "../domain/registry";
import {
  diffSchemas,
  planExport,
  renderSchemas,
  type SchemaDiff,
} from "../domain/schemas";
import type { SchemaFiles } from "../ports";

/**
 * Writes one JSON Schema per type and version of the registry and removes
 * stale schema files; files not named like a schema stay.
 */
export function exportSchemas(
  files: SchemaFiles,
  registry: Registry,
): { written: string[]; removed: string[] } {
  const plan = planExport(renderSchemas(registry), files.list());
  for (const name of plan.remove) files.remove(name);
  for (const [name, content] of plan.write) files.write(name, content);
  return { written: plan.write.map(([name]) => name), removed: plan.remove };
}

/** Compares the schemas the registry renders with the exported files. */
export function checkSchemas(
  files: SchemaFiles,
  registry: Registry,
): SchemaDiff & { expected: number } {
  const expected = renderSchemas(registry);
  const present = new Map(
    files
      .list()
      .map((name) => [name, expected.has(name) ? files.read(name) : undefined]),
  );
  return { ...diffSchemas(expected, present), expected: expected.size };
}
