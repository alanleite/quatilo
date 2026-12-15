# Contract: the `runner` command

The step request, the result, the configuration, the folder layout, the outcomes and the exit codes are defined on `docs/architecture/runner.md`; this contract adds only what the page leaves to the implementation.

## Invocation

```text
bun run runner run-step --config <config.json> --step <step.json> --workspace <folder> --store <folder> --out <result.json> [--keep]
```

`runner` is the package script of `apps/runner` that runs `src/main.ts`; the root `package.json` forwards it.

| Argument | Rule |
| -------- | ---- |
| `--config` | A readable JSON file valid against the page's configuration |
| `--step` | A readable JSON file valid against the page's step request |
| `--workspace` | An existing folder; mounted read-only, never copied |
| `--store` | An existing folder; the content store, holding each content at `sha256/<hex>` (Content store layout) |
| `--out` | A path whose folder exists and that does not exist yet |
| `--keep` | Optional; keeps the run folder and prints its path |

Unknown arguments, missing values and repeated arguments are invalid (exit 2).

## Standard output and standard error

- Standard output carries only run events, one JSON object per line (research R11).
- Standard error carries human-readable messages: the problems of an invalid request, configuration or argument, the path of a kept run folder, and the reason a result could not be written.

## Content store layout

`<store>/sha256/<64 lowercase hex characters>`: the file's bytes. A write goes to `<store>/sha256/.tmp-<id>` and is renamed onto its name, so a name never holds partial content (FR-034). Studio reads and writes the same layout in the same folder.

## Schemas

The step request and the result are strict Zod schemas in `packages/contracts` (`src/domain/runner/step-request.ts`, `src/domain/runner/step-result.ts`, in the domain layer as `docs/architecture/code.md` requires), exported from the package so Studio validates `step.json` and `result.json` exactly as the Runner does. The Runner adds only what depends on its configuration, such as the timeout ceiling.

## Places

`<runsFolder>/places/<index>.lock`, `index` from 0 to `runsAtOnce - 1`, held with an exclusive SQLite lock while a run holds the place (research R5). Nothing else in the runs folder is shared between runs.

## Test environment

| Variable | Used by | Meaning |
| -------- | ------- | ------- |
| `RUNNER_TEST_AI_CREDENTIALS` | The proof, the AgentSession integration tests and the end-to-end tests | Absolute path of the test credentials, outside the repository, in the format the proof decides; missing makes those tests fail |
| `RUNNER_POC_REPEAT` | `bun run runner:poc` | How many times PoC-07 repeats the subagent run; 20 for the report, 1 by default |

The Runner itself reads no environment variable: everything it needs is in its arguments and its configuration.

The integration and end-to-end tests keep their runs folders and stores under `.runner-test/` at the repository root, which is ignored by Git and shared with the Docker virtual machine whenever the repository is (the test workspace is mounted from the repository too), never under `/tmp`, and remove what they create. The test credentials must also be on a shared disk: Colima shares only the folders its configuration lists, such as `~/dev`, not the whole home folder.
