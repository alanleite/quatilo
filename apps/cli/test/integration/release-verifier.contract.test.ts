import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReleaseVerifier } from "../../src/adapters/release-verifier";
import { releaseVerifierContract } from "../../src/testing/release-verifier.contract";

releaseVerifierContract("GitHub provenance", () => createReleaseVerifier());

test("passes the artifact and pinned GitHub provenance policy to the verifier", async () => {
  const folder = await mkdtemp(join(tmpdir(), "q-gh-attestation-"));
  const path = process.env.PATH;
  const commit = "a".repeat(40);
  try {
    await writeFile(
      join(folder, "gh"),
      `#!/bin/sh
set -eu
[ "$1 $2" = "attestation verify" ]
[ "$(cat "$3")" = "artifact" ]
[ "$4 $5" = "--hostname github.com" ]
[ "$6" = "--bundle" ] && [ "$(cat "$7")" = "bundle" ]
shift 7
[ "$1 $2" = "--repo example/quatilo" ]
[ "$3 $4" = "--signer-workflow example/quatilo/.github/workflows/release.yml" ]
[ "$5" = "--source-ref" ]
case "$6" in refs/heads/main|refs/tags/v0.1.0) ;; *) exit 1 ;; esac
[ "$7 $8" = "--source-digest ${commit}" ]
shift 8
[ "$1 $2" = "--signer-digest ${commit}" ]
[ "$3" = "--deny-self-hosted-runners" ]
`,
      { mode: 0o700 },
    );
    process.env.PATH = `${folder}:${path ?? ""}`;
    const verifier = createReleaseVerifier();
    const input = {
      artifact: Buffer.from("artifact"),
      evidence: Buffer.from("bundle"),
      repository: "example/quatilo",
      commit,
      ref: "refs/heads/main",
    };
    expect(await verifier.verify(input)).toBe("verified");
    expect(await verifier.verify({ ...input, ref: "refs/tags/v0.1.0" })).toBe(
      "verified",
    );
    expect(await verifier.verify({ ...input, ref: "refs/tags/v0.2.0" })).toBe(
      "refused",
    );
    expect(
      await verifier.verify({ ...input, ref: "refs/tags/release-x" }),
    ).toBe("refused");
    expect(
      await verifier.verify({ ...input, artifact: Buffer.from("changed") }),
    ).toBe("refused");
    expect(
      await verifier.verify({ ...input, repository: "different/quatilo" }),
    ).toBe("refused");
    expect(await verifier.verify({ ...input, commit: "b".repeat(40) })).toBe(
      "refused",
    );
  } finally {
    if (path === undefined) delete process.env.PATH;
    else process.env.PATH = path;
    await rm(folder, { recursive: true, force: true });
  }
});
