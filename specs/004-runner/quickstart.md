# Quickstart: validating the first Runner

How to prove the feature works on an engineer's machine. Shapes are in `docs/architecture/runner.md` and [contracts/cli.md](./contracts/cli.md).

## Prerequisites

1. Docker running (Colima on macOS: `colima start`).
2. The session image, built from the pinned official OpenCode image: `bun run runner:image`. The Runner never pulls or builds an image.
3. The test credentials: a folder outside the repository, on a disk Docker shares, with one file per test provider, `openrouter` and `claude-code`, as the proof's report names. Set `RUNNER_TEST_AI_CREDENTIALS` to its absolute path in `.env`, as `.env.example` shows. Never commit it.
4. The development database and `DATABASE_URL`, for the rest of the full check (How we work).

## The proof of concept

```sh
RUNNER_POC_REPEAT=20 bun run runner:poc
```

Expected: PoC-01 to PoC-10 pass, PoC-07 twenty times; the run's tokens are printed. Run it again without `RUNNER_POC_REPEAT` for PoC-12. The findings go into `specs/004-runner/poc-report.md`, and the work stops there until Alan approves the report.

## Fast checks

```sh
bun run check:fast
```

Expected: the domain, the use case with the fakes and every fake's contract suite pass with no Docker, image or credentials.

## One run by hand

```sh
mkdir -p ~/quatilo-runner/{runs,store}
bun run runner run-step --config ./runner.json --step ./step.json \
  --workspace apps/runner/test/fixtures/workspace --store ~/quatilo-runner/store \
  --out ~/quatilo-runner/result.json --keep
```

The folders must be on a disk the Docker virtual machine shares: Colima shares only the folders its configuration lists (here `~/dev`), so use such a folder instead of `~` when the home folder is not shared. `runner.json` names the image of `bun run runner:image`, the absolute path of `~/quatilo-runner/runs` and the test credentials; `step.json` asks for the `write-output` skill with one of the test models. Expected:

- exit code 0, and `result.json` with `succeeded`, the files of the fixture's script with their hashes, its fields, usage and an evidence hash;
- each listed hash present in the store, and the evidence document listing one session;
- one JSON event per line on standard output, ending with `run.finished`;
- the run folder's path on standard error, the folder still there because of `--keep`, and `docker ps --all --filter label=quatilo.runner=1` empty.

Try the failure paths: a step with a missing hash gives `content-missing` and no container; an image name that is not on the machine gives `image-missing`; Ctrl-C during a run gives `interrupted` with `cancelled` and no container left.

## The full check

```sh
bun run check
```

Expected: every check passes, including the Runner's integration and end-to-end tests; the end-to-end and AgentSession suites print every run's model requests read from the evidence and fail when the counted total passes 60 (research R7). Without Docker, the image or `RUNNER_TEST_AI_CREDENTIALS`, the check fails and names what is missing.

## Proofs of the critical invariants

Each of CI-001 to CI-007 is proven by breaking its behavior in a scratch change, running the named test, seeing it fail and restoring it (plan.md, Critical invariants). Record the failing output in the task's evidence.
