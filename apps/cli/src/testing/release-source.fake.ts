import type { StageInput } from "../domain/stage";
import type { ReleasePoint } from "../domain/version";
import type { ReleaseSource } from "../ports";

export function createFakeReleaseSource(
  input: StageInput,
  identity: ReleasePoint = {
    version: null,
    commit: input.commit,
    timestamp: "2026-12-15T12:00:00Z",
  },
): ReleaseSource {
  return {
    async latest(request) {
      if (
        request.repository !== input.repository ||
        request.root !== input.root ||
        request.platform !== input.platform ||
        (request.selection?.kind === "tag" &&
          request.selection.tag !==
            (identity.version ?? `release-${identity.commit}`))
      )
        return { kind: "refused", reason: "release unavailable" };
      return {
        kind: "release",
        input: {
          ...input,
          index: new Uint8Array(input.index),
          evidence: new Uint8Array(input.evidence),
          archive: new Uint8Array(input.archive),
        },
        identity,
      };
    },
  };
}
