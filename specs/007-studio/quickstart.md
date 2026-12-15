# Quickstart: try Studio with the Runner

Prerequisites: Docker running, Bun 1.4.5, `bun install`, `bun run runner:image`, and a credentials folder with an `openrouter` API key file, on a disk Docker shares.

```sh
bun run quatilo up --workspace examples/workspace --credentials <credentials folder>
```

In another terminal:

```sh
echo 'a-long-password' | bun run quatilo user add ana
TOKEN=$(curl -s -X POST localhost:4310/sessions -H 'content-type: application/json' \
  -d '{"username":"ana","password":"a-long-password"}' | bun -e 'console.log(JSON.parse(await Bun.stdin.text()).token)')
curl -s -X POST localhost:4310/flow-runs -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"flow":"idea"}'
```

Then read the step with `GET /flow-runs/<flowRun>/steps/describe`, save the input with `PUT …/inputs/idea` and approve with `POST …/reactions`, as [contracts/api.md](./contracts/api.md) shows. The `shape` step starts by itself; read it again until its state is `open`.

## Checks

```sh
bun run db:up
export DATABASE_URL=postgresql://quatilo:quatilo@127.0.0.1:55432/quatilo
export RUNNER_TEST_AI_CREDENTIALS=<credentials folder>
bun run check
```

The full check runs the end-to-end test of the `idea` flow (`apps/studio/test/integration/studio.e2e.test.ts`), which starts its own `quatilo up` with a fresh data folder and removes it at the end.
