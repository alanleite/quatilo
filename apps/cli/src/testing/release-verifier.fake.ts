import type { ReleaseVerifier } from "../ports";

export function createFakeReleaseVerifier(): ReleaseVerifier {
  return { verify: async () => "refused" };
}
