---
name: quatilo-release
description: Propose Quatilo's next version from what entered main since the last vX.Y.Z tag, show its changelog, and create and push the annotated tag only after the maintainer confirms. Use when the maintainer asks to release, publish a version or rehearse a release.
---

# Quatilo release

A merge to `main` publishes nothing. A version is published when its annotated tag `vX.Y.Z` reaches GitHub: the Release workflow builds, attests and publishes it from the tag, with the tag's message as the release notes, marked Latest. [How we work](../../../docs/contributing/how-we-work.md#releases) describes the process.

Pushing a tag publishes to everyone. Never create or push a tag without the maintainer's explicit confirmation of that exact version in the current conversation. In a rehearsal, stop after step 4 and say that no tag was created.

1. From any checkout of the repository, with a work folder outside it:

   ```sh
   git fetch origin main 'refs/tags/v*:refs/tags/v*'
   work="$(mktemp -d)"
   bun scripts/release-changelog.ts plan > "$work/plan.json"
   ```

   Fetch only version tags: a clone that also follows another remote may hold an unrelated tag of the same name, which `--tags` refuses to replace. The plan names the last version (`previous`), the `head` of `origin/main` and one entry per pull request merged since, or per commit pushed without one. Check that the Release run of `main` for the head, or for the newest commit before it that changed more than docs, succeeded: `gh run list --workflow release.yml --branch main --limit 5`.

2. Classify every entry in `$work/classes.json`, keyed by the entry's `key`: `added` (something new a person can use), `changed` (existing behavior or docs a person relies on changed), `fixed` (a defect corrected) or `omit` (nothing a release ships changes, such as repository tooling, CI or tests). Read the pull request with `gh pr view <number> --json title,body,files` when its title is not enough.

3. Write the notes and compute the version:

   ```sh
   bun scripts/release-changelog.ts notes <head> "$work/classes.json" "$work/notes.md"
   ```

   Quatilo is 0.x: any `added` or `changed` entry raises the middle number and resets the last (`v0.1.1` → `v0.2.0`); a release with only `fixed` entries raises the last (`v0.1.1` → `v0.1.2`). `v1.0.0` is a separate decision of the maintainer, not this rule.

4. Show the maintainer the version with the rule that gave it, the full `notes.md`, the omitted entries and the head commit, and ask to confirm that exact version.

5. Only after that confirmation, tag the planned head (not whatever `main` is now) and push the tag. `--cleanup=verbatim` keeps the `##` headings Git would otherwise strip:

   ```sh
   git tag -a <version> -F "$work/notes.md" --cleanup=verbatim <head>
   git push origin <version>
   ```

6. Follow the run with `gh run list --workflow release.yml --event push --limit 1` and `gh run watch <id>`, then confirm with `gh release view <version>` and `gh release list --limit 3` that it is published, Latest, with the notes. If a job fails, rerun it with `gh run rerun <id> --failed` once the cause is fixed outside the tag. Never move or delete a pushed tag without the maintainer's decision.

To rehearse the workflow itself without a tag, dispatch it on a branch: `gh workflow run release.yml --ref <branch> -f rehearse=<version>`. It checks the version, builds with it, verifies the version below and runs the publisher, logging each write without making it. It attests nothing and proves no upgrade; the run of `main` proves the upgrade of the same code.
