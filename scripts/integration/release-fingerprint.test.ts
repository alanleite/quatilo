import { expect, test } from "bun:test";
import { fingerprint } from "@quatilo/release-schema";
import { schemaChecksum } from "../db-prepare.ts";

test("release fingerprint matches schema checksum", () => {
  const files = [
    { file: "first.sql", text: "select 1;" },
    { file: "second.sql", text: "select 2;" },
  ];
  expect(fingerprint(files)).toBe(schemaChecksum(files));
});
