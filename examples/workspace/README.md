# Example workspace

A workspace to try Quatilo's Pilot. It has a team, the catalog with `text`, `textarea`, `number` and `mockup`, the default model and fallback (`models.yaml`, both providers declared in `opencode.json`), Studio's default limits, and the flows of the bet cycle, each requiring the one before:

- `idea`: `register`, a form where people write what they see, for whom and the evidence they have, before any AI writes; then `frame`, where AI turns it into a bet card with a hypothesis in three parts and the riskiest assumption, and may ask questions. A product person approves each step.
- `bet`: `evidence`, where AI proposes the cheapest test of the riskiest assumption and its materials, and each person records what they observed and their verdict, build, stop or reframe, unseen by the others while the version is open; then `decision`, where AI consolidates the verdicts into the decision they support. Product and engineering approve each step: one person holding both roles, or a product person and an engineer.
- `change`: a thin spec that freezes the primary metric, guardrails, rollback threshold and observation window, approved by product and engineering, then a plan with the services it touches and its risk flags, approved by an engineer. An interface change can include one standalone HTML mockup for pinned comments on that spec version.
- `learning`: `read`, a form where people record the measured result and their own reading; a revision request asks AI for the reading against the spec's thresholds, which a product person approves.

And `fix`, a short lane for a bug that requires no other flow: a form that names the metric showing the bug, then a plan of the fix approved by an engineer.

The standalone `feedback` flow is a form with no AI or code host. In Studio web, open **Learning**, choose **New feedback**, save the required field and choose **Approve** to finish it.

`round.md`, which `studio.yaml` names, is what every round is told before its request: what the request holds, what to write and in which language. Studio adds no text of its own. Each skill in `.opencode/skills/` then says only what is particular to its step: the source it reads in the request, the fields it fills, whether it asks questions, and the files it writes. A decision and an outcome are `text` fields whose allowed words the label and the skill list.

When `change` finishes, the listener in `listeners/` starts the Orchestrator's execution `implement` on the same artifact: a session implements the approved plan in the repositories that `services/` declares, a second validates it with the project's own tests, going back to the implementation up to three times, and the `merge` step merges the pull requests, `api` before `web`, which depends on it. The two services are examples: replace their repositories with the company's. Configure `QUATILO_GITHUB_APP_ID`, `QUATILO_GITHUB_INSTALLATION_ID` and `QUATILO_GITHUB_PRIVATE_KEY_FILE` in an unversioned `.env` beside this file. The key path is absolute and outside the workspace and Quatilo repository. Alternatively configure only `QUATILO_GITHUB_TOKEN` for a fine-grained token; never configure both modes.

The format of `teams/` and `studio.yaml` is the Pilot's (`specs/007-studio/contracts/workspace.md`), and so is the format of `listeners/`, `executions/` and `services/` (`specs/016-orchestrator/contracts/workspace.md`); the format of `models.yaml` is in `specs/018-workspace-models/contracts/models.md`.

`studio-navigation.json` arranges the flows in the Studio web app; it is the web app's default navigation.

## Start from it

`quatilo init <folder>` writes this workspace, which the CLI carries, to `<folder>/workspace` without `plugins/plugins.yaml` and with a team of the person running it, and a private `<folder>/credentials` whose README names the provider key files. It validates with no plugin installed. Run `quatilo up` in `<folder>`.

## Try the workspace with simulated plugins

`quatilo init <folder> --demo` creates the same workspace and credentials as
`init` and installs the five built simulators from the release binary, without
Bun, npm or a network connection. It writes their settings in the workspace's
private `.env` and seeds `<folder>/demo-state` beside the workspace. Run
`quatilo up` from `<folder>` to use it. If you move the demo, update the absolute
paths in `.env`.

The plugins only read and write sample state: they deploy nothing, change
no real flags or experiments, measure no live service and send no alerts.
The `feedback` flow needs no AI keys or code host. The example `implement`
execution still needs both to run.

### Prepare a copy from the checkout

From the repository root, use a fresh copy of `examples/workspace` and a new state directory outside that copy:

```bash
bun scripts/prepare-example-launch.ts <workspace-copy> <new-state-folder>
bun apps/orchestrator/src/main.ts validate --workspace <workspace-copy>
bun run quatilo up --workspace <workspace-copy> --credentials <folder>
```

Preparation builds the five disk simulators from the checkout without downloading plugins, installs them under the copy's `node_modules/`, and writes their variable names and local values to the copy's private `.env`. It leaves existing code-host settings in place. Without preparation, the Orchestrator refuses to start with this registry. The credentials folder for an AI session holds an `openrouter` and an `opencode-go` API key file.

The sample inventory declares flag `checkout` and metrics `orders` (product), `errors` (treatment protection) and `api-errors` (service guardrail) for service `api` in environment `test`. Edit `flags/inventory.json` and `metrics.json` under the state folder to match the rollout before approving it. Set `metrics.json`'s `now` to a fresh UTC ISO timestamp (`new Date().toISOString()` in Bun) before the merge checks; an observation older than 60 seconds cannot confirm a resource. Do not substitute invented evidence for a real rollout.

The sample seeds inventory for the merge gate, with no observations for the launch window. Run `bun run launch:simulation` for three complete managed-launch scenarios with a separate scripted provider fixture, disposable resources and no provider or GitHub credentials.
