# Validation: Distribution proof

Run `bun run check:fast`, `bun run check`, `bun run test:integration
apps/cli/test/integration/installed-release.test.ts`, and `bun run test:integration
apps/runner/test/integration/containers.contract.test.ts` from the feature worktree.
Use disposable user services and Docker for both integration files.

The release workflow logs the selected published predecessor and the candidate.
Check that the upgrade step reports preserved account access after the switch
and that publication follows it. A bad predecessor, failed migration, unavailable
service or failed sign-in must exit nonzero before any draft is created.

To exercise the same proof without publishing, put each native archive and
its `release.json` in its own disposable directory. Copy the example workspace
from the predecessor's commit without its `plugins/` directory, as the release
workflow does, and make both versions' pinned session images available to
Docker. Run:

```sh
bun apps/cli/test/integration/release-upgrade-proof.ts \
  "$PREVIOUS_DIR" "$PREVIOUS_COMMIT" "$CANDIDATE_DIR" "$CANDIDATE_COMMIT" \
  "$PREVIOUS_WORKSPACE"
```

The proof uses only the disposable installation, checks sign-in and service
health, then removes its database and user services. The published release
workflow runs this on Linux x64.

See [Configuring the installed Runner](../../docs/architecture/distribution.md#configuring-the-installed-runner)
for operator CLI usage.
