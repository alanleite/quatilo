# Public repository launch checklist

The current private repository keeps its pull-request-only administrator
bypass until the transition. The new public repository uses the full protection
from its first day.

1. Seed the public repository with the approved tree, including `.github/CODEOWNERS`.
   Install the `quatilobot` GitHub App so it can open agent pull requests;
   `@alanleite` is the code owner who approves them.
2. Apply the [public main ruleset](../../.github/rulesets/public-main.json) with
   `gh api --method POST "repos/$PUBLIC_REPO/rulesets" --input .github/rulesets/public-main.json`.
   Confirm there is no bypass, changes require pull requests, stale approvals
   are dismissed and the check comes from GitHub Actions.
3. Enable the Check workflow. In **Settings > Actions > General > Fork pull
   request workflows**, select **Require approval for all outside collaborators**.
   Confirm a fork PR waits for approval and the `check` job must pass before
   merge. Confirm that direct pushes to `main` are blocked.
4. Prove the first signed release. Verify the provenance of `release.json` and
   both bundles before running the installer. Prove a public install and upgrade
   without a token and verify refusal when provenance is absent or invalid.
