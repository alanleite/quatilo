---
pageClass: entries-page
---

# Guarantees

Each company shapes its own process. Some things stay true in every company, whatever the configuration.

## When the relevant capability is available

Each guarantee holds in every release that has the capability it covers. See [Releases](/status/releases) for scope by stage.

**Only the platform writes artifacts**\
AI writes their versions; people attach files, fill their inputs, comment and react, always through Studio. Each person's inputs are recorded with their reaction and never changed. Nobody edits a version, and a comment never creates a version by itself.

**People approve every step**\
Every step of a flow finishes with a person's approval, even a step one person takes alone; the steps of an execution finish by their outcome, with no person in the middle, since people approved the plan it implements. Its rule sets a minimum number of people, at least one, and the roles it requires. The step's skills determine how inputs and revisions work, as [Workspace](/product/workspace#flows) describes. A comment is not a reaction, and a reaction from someone without one of the step's roles does not count when roles are required. Once the people who reacted meet the rule, a revision request produces a new version, and approval by all of them finishes the step; the next step starts by itself. A finished step never changes. Every approval identifies the person who gave it, the roles they held, the exact version and the considered files they approved. Studio counts the reactions deterministically, and only the server decides that a step finished, never a client, a button or text written by AI.

**Only what was approved runs**\
The Orchestrator executes a plan only after the people its flow requires approve it, and only in the approved version. A new version needs a new approval, and since a finished step never changes, the spec a plan rests on stays the one people approved. A launch follows the rollout definition people approved with the spec, never a newer file, and a change whose flag or metrics cannot be confirmed before the merge does not merge.

**Impact is judged, not code**\
No person reviews the code AI writes, except for a critical change: one whose repository requires a review. The Orchestrator waits without a deadline for the required reviews, then merges when the repository's other conditions pass. A change reaches production only through the harness: on its own branch, validated by the steps its execution declares, merged only when every repository's own checks pass, and launched behind guardrails that measure it and roll it back.

**Every spec carries deterministic metrics**\
The change is judged, launched and rolled back by them, not by opinion.

**Quatilo protects a launch; people decide it**\
While a change launches, Quatilo compares each protection metric of the treatment group with the control group. When the treatment is worse beyond the approved limit, it turns that launch's flag off, ends its experiment and alerts, without waiting for anyone; reversing a deployment stays a person's decision. It never promotes a change by itself: at the end, a person decides whether to promote the change or turn it off, from both groups' results side by side. Only one launch runs in a launch area at a time.

**Quatilo verifies itself; each company measures value**\
Quatilo verifies its own behavior. Each company defines the metrics for its changes and measures their business value; passing a platform check does not establish that value.

**Unknown is not success**\
A missing or unknown signal holds the change and calls a person. If the outcome of an external action is unknown, Quatilo never repeats it blindly: it checks what happened before trying again or, when it cannot check, holds and calls a person.

Calling a person means recording a pending request with its reason, visible in Studio to people holding the required role, on the artifact it concerns. It does not imply an external notification.

**Irreversible effects are declared up front**\
Data migrations, messages sent or payments cannot be rolled back. They are listed before launch, with who acts if something goes wrong.

**Sessions are isolated**\
Every agent session gets only the access and credentials it declared. Sessions read the workspace and never change it. Their network is open, so they can reach the internet, the local network and remote MCP servers; a company that wants to restrict it does so in its own infrastructure. A session uses no Git and does not receive the Runner's Git credential: the Runner prepares the repositories before the session and commits and pushes after it.

**Session credentials are explicit**\
The workspace declares the names, not the values, of the variables an agent session receives. Quatilo provides only the vault values declared for that step and records their delivery without recording the values. A session can read and disclose any value it receives; a company limits the impact by granting only the access the step needs. See [Workspace](/product/workspace#variables-and-secrets).

**Capabilities use contracts**\
The Orchestrator reaches deployment, flags, experiments, metrics and alerts through capability contracts, and the code host through its own port. Company execution scripts remain available for other work.

**Everything leaves a record**\
Who decided what, on which version, and what ran as a result.

## Each company configures

The company configures the following in its [workspace](/product/workspace), except its app; session and plugin variable values are managed in the environment's vault.

**Flows**\
Steps, order, the fields of each step and which are inputs, the skills that write its versions, and how many people from which roles approve it. Also the catalog of components its app can show.

**Agentic flows**\
Executions: session steps with their model, skill and context limit, the skills that validate, and where a failing validation goes back and how many times.

**Production**\
Services, lifecycles, guardrails and the signals to watch.

**Integrations**\
Tools, credentials and AI providers. Capability plugins connect the Orchestrator to the company's tools, while execution scripts cover company-specific work; the code host uses a port, GitHub first. The company's systems integrate with Quatilo through Studio's APIs or through plugins.

**Its app**\
A company builds its own app on Studio's APIs, optionally with ready-made components. It finds and follows work in the lists and views its people need, including archived work and work that needs their action.
