# Contract: the `runner` command

The step request, the result, the configuration, the folder layout, the outcomes and the exit codes of `run-step` are defined on `docs/architecture/runner.md` and in `specs/004-runner/contracts/cli.md`; this contract states what spec 005 changes and adds `serve`.

## `run-step`, changed

```text
bun run runner run-step --config <config.json> --step <step.json> --workspace <folder> --store <folder> --out <result.json> [--keep]
```

- `--workspace` with a comma is invalid: exit 2, no result (review finding 2).
- An unexpected error inside a run writes a `failed` result with `runner-failed` and exits 1; when even that result cannot be written, or the error happens outside a run, the reason goes to standard error and the exit code is 3 (review finding 1). Exit code 1 always means a result was written.
- The step request has no `expectFields`; the result's `output` has only `files`; `output/fields.json` is ignored.
- The configuration's `image` must be pinned by digest; the four queue fields of data-model.md are accepted and ignored.

## `serve`, new

```text
DATABASE_URL=postgres://… bun run runner serve --config <config.json> --workspace <folder>
```

| Argument or variable | Rule |
| -------------------- | ---- |
| `--config` | As for `run-step` |
| `--workspace` | An existing folder, no comma, with `.opencode/.gitignore`; mounted read-only in every run |
| `DATABASE_URL` | Required; the PostgreSQL that holds the queue, the content and the facts |

Unknown arguments, missing values and repeated arguments are invalid (exit 2).

| Exit code | Meaning |
| --------- | ------- |
| 0 | Stopped by SIGINT or SIGTERM; every run in progress was cancelled and its attempt finished as failed |
| 1 | A defect stopped the process; the reason is on standard error |
| 2 | The arguments, the configuration, the workspace or `DATABASE_URL` are invalid; nothing was claimed |

- The process takes `session.run` items only, up to `runsAtOnce` at the same time.
- Standard output carries the run events of every run as JSON lines, as `run-step` does; the same events are written as facts. Standard error carries human-readable messages: an unreachable database, a fact that could not be written, a run folder that could not be deleted.
- The container runs as the user and group ids of the `serve` process, as it does for `run-step`.

## The image command

`bun run runner:image` pulls `ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a`, an index with `linux/amd64` and `linux/arm64`. The configuration names that same reference.

## Test environment

| Variable | Used by | Meaning |
| -------- | ------- | ------- |
| `RUNNER_TEST_AI_CREDENTIALS` | The AgentSession integration tests and the end-to-end tests | Absolute path of a folder outside the repository, on a disk Docker shares, with `opencode-go` and `openrouter`, each an API key |
| `DATABASE_URL` | The PostgreSQL integration and end-to-end tests | As in `.env.example` |

`RUNNER_POC_REPEAT` and `runner:poc` are removed with the proof (research R13).
