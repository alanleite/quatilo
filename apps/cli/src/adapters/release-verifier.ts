import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { releaseRepositoryName } from "../domain/installation-settings";
import { stableVersionPattern } from "../domain/version";
import type { ReleaseVerifier } from "../ports";

export function createReleaseVerifier(
  workflow = ".github/workflows/release.yml",
): ReleaseVerifier {
  return {
    async verify({ artifact, evidence, repository, commit, ref }) {
      if (
        !evidence.length ||
        !releaseRepositoryName.safeParse(repository).success ||
        !/^[0-9a-f]{40}$/.test(commit) ||
        (ref !== "refs/heads/main" &&
          !(
            ref.startsWith("refs/tags/") &&
            stableVersionPattern.test(ref.slice("refs/tags/".length))
          ))
      )
        return "refused";
      const gh = Bun.which("gh", { PATH: process.env.PATH });
      if (!gh) return "refused";
      let temporary: string | undefined;
      try {
        temporary = await mkdtemp(join(tmpdir(), "quatilo-attestation-"));
        const artifactPath = join(temporary, "artifact");
        const evidencePath = join(temporary, "attestation.jsonl");
        await writeFile(artifactPath, artifact, { mode: 0o600 });
        await writeFile(evidencePath, evidence, { mode: 0o600 });
        const trustedRoot = process.env.QUATILO_ATTESTATION_TRUSTED_ROOT;
        const child = Bun.spawn(
          [
            gh,
            "attestation",
            "verify",
            artifactPath,
            "--hostname",
            "github.com",
            "--bundle",
            evidencePath,
            "--repo",
            repository,
            "--signer-workflow",
            `${repository}/${workflow}`,
            "--source-ref",
            ref,
            "--source-digest",
            commit,
            "--signer-digest",
            commit,
            "--deny-self-hosted-runners",
            ...(trustedRoot ? ["--custom-trusted-root", trustedRoot] : []),
          ],
          {
            env: { ...process.env, GH_PROMPT_DISABLED: "1" },
            stdin: "ignore",
            stdout: "ignore",
            stderr: "ignore",
            signal: AbortSignal.timeout(60_000),
          },
        );
        return (await child.exited) === 0 ? "verified" : "refused";
      } catch {
        return "refused";
      } finally {
        if (temporary) await rm(temporary, { recursive: true, force: true });
      }
    },
  };
}
