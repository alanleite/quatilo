import type { StageInput } from "../domain/stage";
import type { ReleaseStager } from "../ports";

const equal = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

export function createFakeReleaseStager(
  expected: StageInput,
  schema: string,
  files: ReadonlyMap<string, string>,
) {
  const staged = new Map<string, ReadonlyMap<string, string>>();
  const stager: ReleaseStager = {
    async stage(input) {
      if (
        input.root !== expected.root ||
        input.repository !== expected.repository ||
        input.commit !== expected.commit ||
        input.platform !== expected.platform ||
        !ArrayBuffer.isView(input.index) ||
        input.index.BYTES_PER_ELEMENT !== 1 ||
        !ArrayBuffer.isView(input.evidence) ||
        input.evidence.BYTES_PER_ELEMENT !== 1 ||
        !ArrayBuffer.isView(input.archive) ||
        input.archive.BYTES_PER_ELEMENT !== 1 ||
        !equal(input.index, expected.index) ||
        !equal(input.evidence, expected.evidence) ||
        !equal(input.archive, expected.archive)
      )
        return { kind: "refused", reason: "invalid release" };
      const folder = `${input.root}/stage-${staged.size + 1}`;
      staged.set(folder, new Map(files));
      return { kind: "staged", folder, schema, commit: input.commit };
    },
  };
  return { stager, staged };
}
