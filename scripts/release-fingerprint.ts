import { join } from "node:path";
import { fingerprint } from "@quatilo/release-schema";
import { schemaFiles } from "./schema-files.ts";

export async function fingerprintTree(root: string): Promise<string> {
  const contents = await Promise.all(
    schemaFiles.map(async (file) => ({
      file,
      text: await Bun.file(join(root, file)).text(),
    })),
  );
  return fingerprint(contents);
}
