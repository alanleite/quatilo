/**
 * Exports one JSON Schema per production event type and version, or checks
 * that the exported files are current.
 *
 *   bun packages/contracts/src/main.ts [--check] [--dir <path>]
 */
import { join, resolve } from "node:path";
import { diskSchemaFiles } from "./adapters/disk-schema-files";
import { checkSchemas, exportSchemas } from "./app/schemas";
import { productionRegistry } from "./domain/production";
import { driftReport } from "./domain/schemas";

/** Where the exported schemas are committed. */
const schemaDir = join(import.meta.dir, "../schemas");

function parseArgs(args: string[]): { check: boolean; dir: string } {
  let check = false;
  let dir = schemaDir;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--check") check = true;
    else if (arg === "--dir") {
      const value = args[++index];
      if (!value) throw new Error("--dir needs a path");
      dir = resolve(value);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return { check, dir };
}

const { check, dir } = parseArgs(process.argv.slice(2));
const files = diskSchemaFiles(dir);

if (check) {
  const diff = checkSchemas(files, productionRegistry);
  const report = driftReport(diff, dir);
  if (report.length > 0) {
    for (const line of report) console.error(line);
    process.exit(1);
  }
  console.log(`Exported event schemas are current (${diff.expected} files).`);
} else {
  const { written, removed } = exportSchemas(files, productionRegistry);
  for (const name of written) console.log(`wrote ${name}`);
  for (const name of removed) console.log(`removed ${name}`);
}
