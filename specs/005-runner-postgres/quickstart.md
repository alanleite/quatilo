# Quickstart: The Runner on PostgreSQL

How to see the feature work. The contracts are in [contracts/cli.md](./contracts/cli.md) and [contracts/work-queue.md](./contracts/work-queue.md); the tables in [data-model.md](./data-model.md).

## Prerequisites

- Docker running (Colima on macOS).
- `bun run db:up`, then `DATABASE_URL` set as in `.env.example`.
- `bun run runner:image`: pulls OpenCode's official image by digest.
- `RUNNER_TEST_AI_CREDENTIALS` naming a folder outside the repository, on a disk Docker shares, with `opencode-go` and `openrouter`, each holding an API key.

## Fast

```sh
bun run check:fast
```

Expected: every fast test passes with no database, Docker or credentials, including the work queue's decisions on its fake and the Runner's `serve` use case with a fake clock.

## The queue

```sh
bun test ./packages/work-queue/test/integration
```

Expected: the WorkStore contract suite passes on PostgreSQL; 4 claimers drain 400 items with every item ended once and no overlapping leases; a late finish ordered after a new claim is refused.

## The Runner through the queue

```sh
bun test ./apps/runner/test/integration/serve.e2e.test.ts
```

Expected, each checked by the test:

- An item with input files in the content store is claimed within a second, runs an OpenCode Go main session with an OpenCode Go child and an OpenRouter child, and ends with one `run.attempt-ended` fact whose `item` is `completed`, its result's files in the content store, and the run's facts in order.
- The same run without the `opencode-go` key file, with `attemptLimit: 1`, does not succeed and is given up.
- An image missing from the machine fails three attempts with `image-missing`, then the item is given up; nothing is pulled.
- SIGTERM while a session runs: the process exits 0, the attempt ends `failed` with `cancelled`, and the item is waiting again.
- No container and no run folder are left.

## Linux

On a Linux machine with Docker, Bun and the image:

```sh
bun test ./apps/runner/test/integration/run-as-user.test.ts
```

Expected: the container, running as the current user, writes nested files that the user then deletes with the run folder, and reads a mode-600 credentials file. The recorded output is in `linux-proof.md`.

## Everything

```sh
bun run check
```

Expected: every check passes; the paid request count printed by the end-to-end suites is at or under 60.
