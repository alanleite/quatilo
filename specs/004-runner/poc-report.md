# Proof of concept report: the Runner's session image

**Feature**: [spec.md](./spec.md), User Story 1 (PoC-01 to PoC-12) | **Date**: 2026-12-05 | **Status**: Approved by Alan on the condition that PoC-07 passes 20 of 20 on the final image, which it did (T015)

## The final image

- **Image**: `quatilo-runner-session:oc2.4.5-cc2.1.319`, built by `bun run runner:image` from `apps/runner/image/Dockerfile`. The image ID is `sha256:16e3eda3b3389187a1c16907f61ecaedbe12e672d764429bf5100e1a5a91b711`.
- **Contents**: the official OpenCode V2 image `ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a` (OpenCode 2.4.5, Alpine), plus Node and the Claude Code CLI 2.1.319 (`@anthropic-ai/claude-code` and its `linux-<arch>-musl` binary), plus a small entry point.
  - The entry point exports `CLAUDE_CODE_OAUTH_TOKEN` from `/run/secrets/ai-providers/claude-code` when that file exists, then runs `opencode` with the Runner's arguments.
  - Nothing of a machine is baked in. The Runner never pulls or builds an image at run time.
- **Why derived**: OpenCode's `claude-agent` provider drives the Claude Agent SDK, which runs the `claude` CLI, and the official image has neither Node nor the CLI. Alan accepted a derived image: official V2, plus Claude Code, built by a repository command and never pulled at run time.
- **Why V2, not V1**: the first proof ran on `latest`, which is still OpenCode 1.19.6 (V1). V2 is what this machine runs (2.4.3), and it is what the page's design describes: background subagents and reports waiting in an inbox. The V1 results are kept under [History: the V1 proof](#history-the-v1-proof).

## What ran

- **Machine**: macOS on Apple silicon, Docker 29.2.1 in Colima (aarch64).
- **Code**:
  - `apps/runner/src/adapters/docker-containers.ts`;
  - `apps/runner/src/adapters/opencode-session.ts`, which uses V2's routes;
  - their fakes and contract suites;
  - the proof itself, `apps/runner/test/integration/poc.proof.ts`, run by `bun run runner:poc`. It records a summary, with no message and no credential, after every run and every failure.
- **Models**:
  - main sessions: `openrouter/anthropic/claude-haiku-5.5`;
  - `child-a`: `claude-agent/haiku`, through Claude Code with a token supplied by the maintainer;
  - `child-b`: `openrouter/openai/gpt-4.1-nano`;
  - PoC-05: a main session on `claude-agent/haiku`.
- **Credentials**:
  - a folder (mode 700) outside the repository and on a disk Colima shares, holding `claude-code` (the Claude Code token) and `openrouter` (the OpenRouter key), each mode 600;
  - both files were written from a private key file with `umask 077`;
  - no value was printed, logged or committed.
- **Runs on the final image**:
  - the Containers contract on Docker, 5 of 5;
  - the AgentSession contract on OpenCode 2.4.5, 4 of 4;
  - the full proof, 5 of 5 groups, with no failure;
  - PoC-06/07 with `RUNNER_POC_REPEAT=20`, 20 of 20, with no failure recorded.

## Results on the final image

| Criterion | Result | Evidence |
| --------- | ------ | -------- |
| PoC-01 Lifecycle | Pass | Started hardened with pulling off and a random server password per run. Answers only on `127.0.0.1`. Session created with a client id and the model; instructions sent with the skill attached; end observed; stop on request; messages and usage read; listing empty after removal. The context limit goes through `OPENCODE_CONFIG_CONTENT` (`ContainerSpec.env`). |
| PoC-02 Arrival | Pass | `not-arrived` before the send. The message is found by its id right after. A second send with the same id adds no message: one user message after two sends. |
| PoC-03 Read-only workspace | Pass, with one requirement | Skills and agents load from the read-only workspace, whose hash is unchanged afterwards. The workspace needs `.opencode/.gitignore` (decision 4). The workspace's agents appear only from the second `/api/agent` call (decision 6). |
| PoC-04 Effective access | Pass, Linux unverified | Same probe results as on V1: no write outside output, `/tmp` and `/root` (the last two tmpfs); no capability; no new privileges; configured limits; user root. Known gaps: the credentials are readable and the internet is open. |
| PoC-05 Two providers' credentials | Pass | A main session on `claude-agent/haiku` succeeded through Claude Code (about 20 000 input tokens) and wrote the step's files. OpenRouter sessions ran on its key. Both credentials come from the same read-only folder, one file per provider. |
| PoC-06 Two subagents in parallel | Pass, 20 of 20 and in the full proof | Both children are busy at the same moment, both barriers print `met`, `child-a` runs on `claude-agent/haiku` and `child-b` on `openrouter/openai/gpt-4.1-nano`, and the usage of all three sessions is read. In every run the main session went idle while its children still worked, which is V2's background subagents. |
| PoC-07 End signal | Pass, 20 of 20 | With the V2 signal (decision 2), no run was reported finished, by two finished snapshots one second apart, before the main session's last step (`summary.txt`) was written, and no failure was recorded. |
| PoC-08 Token counts | Pass, with a decision | V2's `tokens` are optional on each assistant message and always present on each session. A session that failed before calling a provider showed zeros on the session (decision 7). |
| PoC-09 Stopping with children | Pass | `interrupt` on every session made the three idle with no running job in about 3 s. Messages were readable before removal, and the container was gone afterwards. |
| PoC-10 Permissions and questions | Pass | A shell command under an `ask` rule appears in `GET /api/permission/request` and is refused with `decision: reject`. A question appears as a form in `GET /api/form` and is refused by deleting the form. Both sessions end normally, and nothing is granted. |
| PoC-11 Report | Pass | This document. |
| PoC-12 Reproducible | Pass | The full proof and the 20-repetition run passed on the final image. Without `RUNNER_TEST_AI_CREDENTIALS` the command fails, naming the variable, with no model call. |

## Requests and cost on the final image

A request is one assistant message. Cost is what OpenCode computed from OpenRouter's prices; requests through Claude Code are counted, not priced.

| Run | Requests (OpenRouter + claude-agent) | Input tokens | Output tokens | Cost (US$) |
| --- | ------------------------------------ | ------------ | ------------- | ---------- |
| Full proof (`RUNNER_POC_REPEAT=1`) | 21 (17 + 4) | 161 642 | 1 602 | 0.0022 |
| PoC-06/07, 20 repetitions (19:41 to 19:45 UTC) | 183 (143 + 40) | 1 489 163 | 14 803 | 0.0243 |
| One orchestrated run | 9 (7 + 2) | about 74 000 | about 740 | about 0.0012 |
| One simple run on OpenRouter | 2 | about 15 000 | about 60 | about 0.0002 |
| V2 exploration, contract runs and fixes | about 60 | | | about 0.01 |

Requests through Claude Code are counted, not priced. A full check, at about 40 requests of which about 6 go through `claude-agent`, costs about US$0.01 on OpenRouter.

## Decisions for the page and `decisions.md`

These are applied with Alan's approval of T015, which holds once PoC-07 passes 20 of 20 on the final image.

1. **Image**: `quatilo-runner-session:oc2.4.5-cc2.1.319`, built by `bun run runner:image` from the official V2 image pinned by digest, plus Claude Code 2.1.319. "Agent execution" in `decisions.md` becomes final, and so do "The OpenCode image" on the page and "The final Runner image" in `overview.md`.
2. **End signal (V2)**. The run is finished when all of these hold in two snapshots one second apart:
   - no session of the run (the main session and every descendant, found with `GET /api/session?parentID=`) is in `GET /api/session/active`;
   - no subagent job of the run is running (`GET /api/experimental/job?sessionID=<main>&descendants=true&kind=subagent&status=running`);
   - no session of the run has an item in its inbox (`GET /api/session/{id}/inbox`);
   - no permission request (`GET /api/permission/request`) or form (`GET /api/form`) of the run is pending;
   - the main session's `outcome` is not `failed`.

   The main session going idle is not enough: in every orchestrated run it went idle while its children worked. Stopping uses `POST /api/session/{id}/interrupt?resume=false` on every session of the run. The page's "The end signal with subagents" becomes decided in these terms.
3. **Credentials: a read-only folder, one file per provider.** OpenRouter's key is named by the workspace's configuration as `{file:/run/secrets/ai-providers/openrouter}`. Claude Code's token is `claude-code`, which the image's entry point hands to Claude Code. The page's folder layout and its "credentials are a file" change to a folder, `decisions.md`'s credentials item too, and the configuration's `credentialsFile` becomes `credentialsFolder`.
4. **The workspace holds `.opencode/.gitignore`**, or the Runner refuses it with exit 2 (decided by the lead; spec FR-005, FR-006, US4-16). Page and `docs/product/workspace.md` change with it.
5. **Server password**: the Runner gives each run a random password in `OPENCODE_SERVER_PASSWORD` and calls V2's routes with Basic authentication as `opencode`. A wrong password is refused, as the contract proves. The V1 routes that V2 still serves answer without the password. This answers part of follow-up T067, and the remaining part stays open.
6. **Readiness**: the server is ready only when two `/api/agent` reads 500 ms apart agree, since the first read triggers loading the workspace's configuration and lists only the built-in agents. Readiness also needs `claude-agent`'s external login connected (`POST /api/integration/claude-agent/connect/external` with `claude-login`) and its models listed. That connection lives in OpenCode's data, so every new server needs it, and a session started right after connecting fails.
7. **Token counts**: on V2 a message may omit `tokens`, and a session that failed reports zeros. The Runner treats a session whose `outcome` is `failed` with zero tokens, or any assistant message without `tokens`, as "did not report", so `usage` is `null`. The page's "Missing token counts" becomes decided.
8. **Sent once, safely**: V2 makes a session and a message idempotent by a client-chosen id. Sending again with the same id returns the first message. The Runner keeps the page's rule (never resend without proof that the message did not arrive) and gains a safe way to resend: with the same id, a second send cannot add a second message. The page's "The instructions are sent once" gains this sentence.
9. **Arrival**: checked by the message's id (`GET /api/session/{id}/message/{messageID}`, then the inbox).
10. **Context limit**: through `OPENCODE_CONFIG_CONTENT` in `ContainerSpec.env`, passed to Docker by name so no value shows in a command line.
11. **Docker restart mid-run**: the container dies with exit code 137, not out of memory, and stays listed. The wait reads the container's state on every poll and ends the run with `container-failed` (history, finding 16).
12. **Linux**: file ownership and a mode 600 credentials file read by root without capabilities are still unverified. The Runner will likely start the container with the engineer's uid (`--user`).

## Not verified

- Linux (decision 12).
- An answer that omits `tokens` on a successful message (decision 7).
- The cause of repetition 8's failure in the V1 proof, which was never reproduced (history).

## History: the V1 proof

The first proof ran on `ghcr.io/anomalyco/opencode@sha256:de0dcdfb45b47080f9c01770cdd1c7af514cc2fb3dcd6cc3253b792fadb92dfa` (OpenCode 1.19.6, V1), the `latest` tag. It passed every criterion except PoC-05.

- PoC-07 passed 20 of 20 in its third attempt (18:49 to 19:23 UTC). The first attempt was cut by a Colima restart (finding 16) and the second was stopped by the user.
- On V1 the `task` tool blocked the main session until each child reported, and there was no inbox. The V1 signal was every session idle, nothing pending and no error, which would be wrong on V2.
- PoC-05 failed because Anthropic's API refused OpenCode's own `anthropic` provider with the Claude Code token (HTTP 400). The final image reaches Claude through Claude Code with the `claude-agent` provider instead.
- On V1 the cheapest model, `gpt-4.1-nano`, failed the probe 2 times in 4, so main sessions moved to `claude-haiku-5.5`.
- Repetition 8 of the second attempt failed for an unrecorded reason, and no later run reproduced it. Since then every failure's reason is recorded.
- The V1 proof made about 330 requests, roughly US$0.09.
- **Finding 16, Docker restarted mid-run**: Colima restarted at 18:01:58 UTC because of infrastructure work on this machine.
  - The run's container died with exit code 137, not out of memory, and stayed listed as exited; OpenCode's data was lost.
  - The proof's wait hung, because it polled only OpenCode.
  - Implication: the Runner's wait reads the container's state on every poll (decision 11).
