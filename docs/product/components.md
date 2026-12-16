---
pageClass: entries-page
---

# Components

Quatilo has three components. Quatilo does not define the flow:
each company defines its own flows in the [workspace](/product/workspace), and Studio runs them. All three components read the workspace.

```mermaid
flowchart TD
  app["Company app"]
  studio["Studio"]
  orch["Orchestrator"]
  prod["Production"]
  runner["Runner"]
  agents["AI agents"]

  app -->|API| studio
  studio -->|approved plan| orch
  orch --> prod
  studio <-->|AI sessions| runner
  orch <-->|AI sessions| runner
  runner --> agents

  classDef company stroke-dasharray: 5 5
  class app,prod,agents company
```

Dashed boxes belong to the company. Arrows show what each component provides or receives. How the components communicate inside Quatilo is in [Communication](/architecture/communication).

**Studio** is where each company runs its own flows.
People and AI collaborate on artifacts: AI writes versions, people fill
their inputs, comment and react. Studio exposes APIs, so each company may build its own app
on top of it or start from Quatilo's optional Studio web app.

**Runner** is the bridge to AI agents. It runs agent sessions for
Studio and the Orchestrator, without requiring a single AI provider.

**Orchestrator** takes an approved plan to production and judges the
change by its impact, never by a review of its code. It executes the
plan, merges it, launches it behind guardrails, watches the metrics,
manages the lifecycle and rolls back when needed.

## Responsibilities

### Studio: owns decisions and artifacts

- Loads and runs the flows each company defines in the workspace: steps, their fields, the skills that write versions, and the roles and number of people that approve each step.
- Owns every artifact, the id everything about one piece of work hangs from, with every version its flows write, such as specs and plans. Only the platform writes them: AI writes versions, people fill inputs, comment and react. A comment never creates a version; AI writes one when people request a revision.
- Keeps each artifact's file library: files people attach and files rounds write for people, with their history and which ones are considered, so AI uses the considered files and every approval records them.
- Validates every field against its catalog entry, whatever the component, so a company adds components, such as a mockup of HTML pages, without a change to Studio, and keeps comments pinned to a place in what a field shows.
- Records each new version an AI session writes, after checking that it comes from the current attempt. The Runner only uploads the content.
- Makes sure every spec carries deterministic metrics to judge, launch and roll back the change.
- Brings context to decisions: research, data analysis, analytics.
- Records who approved what, on which version.
- Shows each execution run on its artifact, and records a request to run an execution again from a person holding one of the roles the execution names.
- Shows the requests that call a person, with their reason, to the people holding the required role.
- Exposes everything through APIs.

### Orchestrator: owns the change, from approved plan to production

- Gives engineers full flexibility to build their own agentic development flows:
  - review strategies
  - which model, and what kind of thinking, each step uses
  - composition of skills
  - scripts that drive the lifecycle
  - different production lifecycles
  - integration with any tool, through workspace scripts
- Evaluates the workspace's listeners and starts what they declare when the event they name happens.
- Executes approved plans as the workspace's executions define, sending session steps to AI agents through the Runner and running script steps.
- Reaches the code host through its port, GitHub first, and production tools through capability plugins; company-specific execution scripts remain available.
- Merges the change's pull requests when all of them are ready, in the order of the dependencies between services, and owns deploy, feature flags and revert.
- Checks that what it runs is still the approved version.
- Verifies the result with deterministic checks and the metrics of the service and the spec, and sends a failing validation back to the step its execution names, up to its limit.
- Launches behind guardrails, following the rollout definition approved with the spec: a feature flag and an A/B experiment with a fixed split, one launch at a time per launch area. It turns a launch's flag off and ends its experiment when its treatment group breaches a protection metric against its control group, and leaves promotion to a person.
- Controls the lifecycle: advance, pause, roll back.
- Treats a missing or unknown signal as not success: it holds and calls a person.
- Reports status and results back to Studio.

### Runner: owns agent execution

- Runs AI agent sessions for Studio and the Orchestrator.
- Does not require a single AI provider. [Releases](/status/releases) says which providers each release supports.
- Isolates each session: only the access and credentials it declared, with the workspace read-only; its network stays open, as [Guarantees](/product/guarantees) describes. The session uses no Git and holds no Git credential: the Runner prepares the repositories before the session and commits, pushes and opens the pull requests after it, so the agent never sees the token.
- Prepares each run from scratch and cleans it up afterwards: the artifacts at the exact version, every declared repository on the artifact's branch, and the workspace. Code passes from one step to the next only through Git.
- Tracks each session from start to result. An interrupted attempt may restart from scratch; the requested work stays tracked until it succeeds or a failure is reported, and an accepted result is published at most once.
- Returns the result and the evidence of what the agent did: it uploads the content of new artifact files, and pushes the commits to the artifact's branch. Studio records the artifact version, and the Orchestrator decides what comes next. It does not judge quality or approve anything.
