import { schemaFilesContract } from "../src/testing/schema-files.contract";
import { fakeSchemaFiles } from "../src/testing/schema-files.fake";

schemaFilesContract("in-memory fake", () => fakeSchemaFiles());
