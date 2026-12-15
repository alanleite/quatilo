# Research: Synthetic test harness

## Session boundary

**Decision**: Retain the real OpenCode container and route its provider requests to a local scripted OpenAI-compatible provider in a test image, with the same Runner adapter and tool execution.

**Rationale**: The shared AgentSession contract checks actual OpenCode sessions, child discovery, permissions, forms, usage and provider failure mapping. A fake OpenCode HTTP endpoint could reproduce the same mistaken assumptions as the adapter and would no longer exercise the real server. A test provider preserves that boundary and makes decisions deterministic.

**Alternatives**: An in-process fake or a replacement OpenCode HTTP server are simpler but lose real OpenCode behavior. An external local provider requires a host route from the container and adds networking; putting the provider inside the test image lets it use loopback.

**Evidence**: `apps/runner/test/fixtures/workspace/opencode.json` configures the local OpenAI-compatible provider; `apps/runner/src/adapters/opencode-session.ts` uses OpenCode HTTP routes. The pinned image runs OpenCode 2.4.5, with `sh` and `nc` but no Bun executable; the test image supplies the compiled scripted provider. Focused synthetic verification is recorded below and in [quickstart](quickstart.md).

**Offline provider prototype**: Bun 1.4.5 compiled a minimal provider with
`--target=bun-linux-arm64-musl`; it ran in the pinned Alpine ARM64 image.
With Docker `--network none`, the real OpenCode CLI reached that provider on
container loopback, consumed a scripted OpenAI-compatible event stream and
printed the scripted answer. OpenCode also sent a separate title request.
That prototype did not cover the full scenarios. No real model or external
provider was contacted.

A second offline prototype streamed a scripted `shell` tool call to OpenCode;
OpenCode executed the fixture shell script inside the container and returned
the scripted final answer. That prototype proved only one tool-call format;
the focused suites below provide the broader synthetic evidence.

## Scenario mapping

| Existing scenario | Synthetic replacement and retained evidence |
| --- | --- |
| Runner AgentSession contract | The same contract drives real OpenCode through a local provider. It checks arrival, usage, child sessions, permissions, questions, interruption, authentication refusal and switching. |
| Runner `run-step` | The same process tests retain their assertions, including the actual access probe, local Git push, stand-in pull request, fallback, OOM, cancellation, timeout and concurrency. Commands are supplied as scripted tool calls. |
| Runner `serve` | The same queue, PostgreSQL, evidence, fact and cleanup assertions remain. The missing live Go credential scenario is replaced by a scripted local authentication refusal and one-attempt give-up. |
| Studio `idea` and `bet` | The same `quatilo up`, two people, API, queue, Runner, facts and lifecycle assertions remain. Scripted field values are synthetic; the test does not prove that a model interprets the submitted answers or generates meaningful content. |
| Orchestrator | The existing test already plays the Runner and uses local Git and a local code-host stand-in; it is unchanged. |
| No-model container contracts | The original pinned image and direct Docker adapter remain in the container contract, cleanup and user/access tests. |

Focused synthetic runs passed the AgentSession contract (10 tests), Runner
`run-step` (25 tests), Runner `serve` (15 tests) and Studio end to end (8 tests).
These are not proof of live model compatibility or provider error semantics.

## Coverage boundaries

The Runner's shared AgentSession contract, `run-step.e2e.test.ts`, `serve.e2e.test.ts`, and Studio's `studio.e2e.test.ts` formerly depended on real models. Their Quatilo and real-container assertions remain, including the `probe.json` access checks, Git boundary and fallback, plus the no-model `run-as-user.test.ts`. The Orchestrator already used a synthetic Runner and local Git host.

A scripted 401 or invalid request verifies the pinned OpenCode and Runner handling of that response, not that a live provider currently uses the same error, accepts a credential, supports a model or reports accurate usage. The former missing-Go-key case in `serve.e2e.test.ts` specifically checked a real provider's configuration behavior; a live test would require a separate explicit invocation.

`session-workspace.test.ts` formerly tested substitution of the real
OpenCode Go model through `RUNNER_TEST_GO_MODEL`. That override is obsolete in
the synthetic gate; replacing this test with a check that the fixture never
selects an external model no longer proves live provider selection. The
missing-Go-key test likewise cannot prove live Go credential handling without
contacting that provider; its replacement must assert a scripted local
credential refusal and the resulting Runner state instead.

## Network boundary

**Decision**: Test-only containers must have no external route, even when ambient credentials exist, and no test workspace may select an external provider. Use a test-only dual-network relay to forward host-local traffic to the session's internal network, with no change to production Runner networking. Unexpected provider requests are recorded where the tests can see them and fail the scenario even if fallback succeeds.

**Prototype**: On Colima, an internal-only session network left Docker's published port unbound. A separately started Bun relay attached to the internal network and the normal Docker network forwarded authenticated host-local `/api/agent` to the pinned OpenCode image and returned HTTP 200; an external TCP connection from the session container failed. The named test containers and network were removed afterward. No model was called. The integration tests also verify the relay, blocked egress and network cleanup after interruption and failure.

**Alternatives**: Dummy keys alone cannot guarantee no calls. Removing container network entirely would prevent the Runner from reaching OpenCode's published port.
