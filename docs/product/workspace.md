---
pageClass: entries-page
---

# Workspace

The workspace is the configuration of a Quatilo environment: a folder that builds how Quatilo behaves while it runs. Studio, the Orchestrator and the Runners read it, and the Runners get it read-only. It is where the company's harness engineers evolve the environment: its flows, its agentic flows, its scripts and the skills its agents use. What each release includes of it is in [Releases](/status/releases).

```mermaid
flowchart LR
  ws["Workspace"]
  db["PostgreSQL<br/>state of the work"]
  studio["Studio"]
  orch["Orchestrator"]
  runner["Runners"]

  ws --> studio
  ws --> orch
  ws -->|read-only| runner
  studio <--> db
  orch <--> db
  runner <--> db
```

## What it holds and what it does not

**Only what changes rarely**\
The workspace holds configuration: who takes part, which flows exist, how the Orchestrator executes, which services exist and how Quatilo reaches the company's tools. Everything that changes with the work, such as artifacts, versions, runs, facts and work items, lives in PostgreSQL, never in the folder.

**Names in the workspace, values in the vault**\
Flow steps, executions and capability plugins declare variable names, never their values. Authorized people manage those values in the Quatilo environment's vault. No password, token or key is committed to the workspace. See [Variables and secrets](#variables-and-secrets).

**Its own repository**\
Versioning the workspace in Git is encouraged, not required. When it is versioned, it lives in its own repository, separate from the repositories of the company's services.

**Updated by hand, outside Quatilo**\
Quatilo never changes the workspace. People update the folder outside Quatilo, for example by pulling a new commit, and from then on Studio, the Orchestrator and the Runners use what the folder holds.

## Quick start

**Start Quatilo**\
`quatilo up` starts Quatilo on the company's machine.

**Start from a template**\
`quatilo init <folder>` generates a starting point for a company: the standard workspace, with the [standard flows](#the-standard-flows), the catalog and a team of the person who ran it, holding every role the flows name so they can work alone, and a private folder for the AI providers' keys. `quatilo up` in that folder then finds both and creates that person's account, showing its password once. The company edits the workspace as its own. A copy of the Studio web app, to use or change, is also a starting point; how it is offered is not decided.

**Try a demo**\
`quatilo init <folder> --demo` adds simulated deploy, flag, experiment, metric and alert providers to the starting workspace. They use disposable state inside the demo folder; they make no real changes, collect no live measurements and send no alerts. To try a flow without AI keys or a code host, open **Learning** in the Studio web app and choose **New feedback**. Record feedback and approve it to finish the flow.

## What each folder configures

```text
workspace/
  teams/        people and their roles
  flows/        the flows Studio runs
  catalog.yaml  the components a step's fields may use
  models.yaml   the models and optional image of every AI session
  listeners/    what happens when something ends
  executions/   how the Orchestrator executes a change
  services/     what the company runs in production
  scripts/      company-specific execution work
  plugins/      selected capability providers
  .opencode/    skills and the rest of the OpenCode configuration
  .env          script and component settings, never versioned
  (options for Studio, the Orchestrator and the Runners)
```

The examples on this page are illustrations: the format of these files is not decided, and each company chooses its own names, roles, steps and numbers.

**`teams/`**\
The access map: for each person, an email, a name, a username and their roles. A person can have several roles. Flows refer only to roles.

```yaml
# Illustration: the format is not decided.
version: 1
members:
  - email: ana@example.com
    name: Ana Lima
    username: ana
    roles: [product]
  - email: caio@example.com
    name: Caio Reis
    username: caio
    roles: [engineering, product]
```

**`flows/`**\
The flows Studio runs, step by step. A flow may identify a step's field as the source of the artifact's title; a skill writes it. A flow and its steps may tag the artifact. How a flow works is in [Flows](#flows).

**`catalog.yaml`**\
The components the company's app can show, which every field of a step uses: for each, a description so AI knows when to use it, its props, exactly as the app's component receives them, the prop that holds the value and, optionally, a schema for that value. A new workspace starts with `text`, `textarea` and `number`, and the company adds the components its app implements. How Studio uses it is in [Studio](/architecture/studio#the-catalog).

**`models.yaml`**\
The model every AI session uses with its thinking, and the model it falls back to with its own thinking, in one file that Studio, the Orchestrator and the Runners all follow. A step of a flow or of an execution names a model or a thinking only to change them. When the AI provider refuses or fails a session's model, because of a refused credential, a usage or rate limit or an outage, and not because of a bad answer, the session goes on with the fallback, from where it stopped, and what ran says so. Each model's provider is one the workspace's OpenCode configuration sets up. How the Runner switches is in [Runner](/architecture/runner#when-the-provider-fails).

The optional `image` selects the environment for every session; see [Runner](/architecture/runner#rules-it-keeps).

```yaml
version: 1
image: company/session:local
default:
  model: opencode-go/glm-5.4
  thinking: high
fallback:
  model: openrouter/anthropic/claude-haiku-5.5
  thinking: low
```

| A step names | Its sessions run on |
| ------------ | ------------------- |
| nothing | the default model with the default thinking |
| only a thinking | the default model with that thinking |
| a model | that model, with the step's thinking or none |

The fallback is always the workspace's, with its thinking.

**`listeners/`**\
What happens when an event happens, such as a flow ending: start another flow, start an execution or run a script, on the same artifact.

```yaml
# Illustration: the format is not decided.
version: 1
on: flow-run.finished
flow: change
do:
  - execute: implement
```

**`executions/`**\
How the Orchestrator executes an approved change. How an execution works is in [Executions](#executions).

**`services/`**\
One file per service the company runs: its repository, the services it depends on, the metrics it always has and the configuration of each environment, such as stage and prod. Every repository Quatilo touches is declared here.

To require human approval before merge, configure the service's base branch in GitHub: under `Settings → Rules → Rulesets`, require a pull request with at least one approval. Keep the Quatilo GitHub App subject to the ruleset and restrict who can approve or bypass it through GitHub. The approval is on the pull request; [the Orchestrator waits for GitHub's decision](/architecture/orchestrator#merge).

Set `merge: { method: squash }` in a service to select squash. The choices are `merge` (merge commit), `squash` and `rebase`. Omitting `merge` uses GitHub's default. The selected method must be allowed by the repository and its target branch rules.

Set `signedCommits: true` on a service to require GitHub App signatures on changes the Runner publishes for it. The [Runner's code sessions](/architecture/runner#code-sessions) describe the repository and credential requirements.

`launchGuardrail` names the metric for service-wide launch protection, the minimum sample, the anomaly rules, the bad direction and the limit. Group-specific rules live in the approved rollout definition. See [production protection](/architecture/orchestrator#production) for how both are used.

```yaml
# Illustration: the format is not decided.
version: 1
id: checkout-web
repository: git@github.com:example/checkout-web.git
branch: main
dependsOn: [payments-api]
merge: { method: squash }
metrics:
  - checkout_payment_errors_total
environments:
  stage:
    url: https://stage.checkout.example.com
  prod:
    url: https://checkout.example.com
```

**`scripts/`**\
Company-specific work run by an execution. See [Variables and secrets](#variables-and-secrets).

**`plugins/`**\
The company selects a provider for each Orchestrator capability it uses. Each provider declares the environment variables it receives; the workspace stores variable names, not their values, which come from the vault. See [Orchestrator](/architecture/orchestrator#capability-plugins).

**`.opencode/`**\
The skills and the rest of the OpenCode configuration, the same for every Runner. Skills live here; there is no separate skills folder. It holds a `.gitignore`, which OpenCode otherwise tries to write into the read-only workspace; a Runner refuses a workspace without it.

**Options for Studio, the Orchestrator and the Runners**\
The settings of each component in this environment, such as the context limit and timeout of Studio's rounds when a step declares none.

## Flows

**Tools, not a flow**\
Quatilo does not decide a company's flow: it gives the tools that make flows possible. A flow run works on an artifact, the id everything about one piece of work hangs from, which several flows and the implementation share, one flow run at a time. It runs its steps one at a time, in order, and a step reads what earlier steps left in the artifact. How Studio runs them is in [Studio](/architecture/studio).

**A step is fields, skills and a rule**\
Each field is a component of the catalog with its props. A read-only field is filled by AI and everyone sees it. A field that is not read-only is an input that people fill: while the version is open, each person sees only their own, so that no one steers the others, as in a brainstorm. A person must fill a required input before they can react. Up to two skills write the versions: one the first, the other each new one. A step with a skill needs a revision skill; a step with no skills opens from its declared fields without AI and cannot be revised. A read-only field on a step without skills cannot be filled there. AI may also add fields to a version, using the catalog, such as questions it needs answered.

**A step can read service code**\
A step may give its rounds read-only access to the repositories of services declared in `services/`, either all services or the ones it names. Without this access, its rounds receive no service code. A round never changes a repository, creates a branch or opens a pull request.

Declare `code: { read: true }` on the step for all services, or `code: { read: true, services: [checkout-web] }` for a selection.

**Variables for a flow step**\
A flow step may name the environment variables its agent sessions receive. A step that names none gives its sessions none from the vault. Quatilo refuses a session before it starts when a declared value is unavailable.

**A flow can require others**\
A flow may list the flows it requires, by id, such as the flow that plans the implementation requiring the flow that specifies the product change. It starts only on an artifact where each of them finished, so it never starts on a new, empty artifact; a flow that requires none starts on a new artifact or an existing one. A flow runs once on an artifact, apart from the new runs that [reopening a step](#flows) starts, and each artifact shows which flows ran on it and whether they finished. How Studio checks requirements is in [Studio](/architecture/studio#the-parts).

**A flow can tag the artifact**\
A flow may declare the tags it gives an artifact when it starts there, and each step may apply tags and remove tags when it finishes, such as a fix flow that marks its artifact `hotfix`, or a plan's approval step that replaces `draft` with `approved`. The company's app reads the tags to tell kinds of work apart and give each its own interface, and finds the artifacts that carry a tag. Only these declarations change tags, always the same way: no person and no AI applies or removes one. A tag is lowercase letters, digits, `-` and `:`, starts with a letter or a digit and has at most 32 characters, such as `long-term-plan` or `team:payments`; Studio refuses a flow with any other text as a tag. Nothing registers tags: the text is the tag. An artifact has each tag once, applying one it has or removing one it lacks changes nothing, and every change stays in its history, with the flow and the step that made it.

```yaml
version: 1
id: plan
name: Long-term plan
tags: [long-term-plan, draft]
steps:
  - id: approve
    name: Approve the plan
    tags:
      apply: [approved]
      remove: [draft]
    fields:
      - name: plan
        component: textarea
        props: { label: The plan }
        required: true
```

**A flow can let people reopen a step**\
A flow names the roles that may reopen its finished steps under `reopen`; without it, nobody may. A person holding one of them reopens a finished step of the artifact's newest flow run with a written reason, such as an engineer reopening the plan that led to a bad implementation. Nothing is edited: a new flow run starts from that step, with the steps before it approved as they were, and the earlier run stays in the history as superseded. The reopened step and every step after it lose their approval and run again: each round receives its step's earlier versions, with their comments and reactions, and the new versions before it, and the reopened step's first round also receives the reason. People approve each step again under the same rule, the same number of people and the same roles. The history shows who approved before, who reopened and why, and who approved again.

When the artifact has an execution, reopening also depends on it:

- **A merged pull request**, merged by Quatilo or by a person on the code host: the artifact is frozen, and no step can be reopened. A further change is a new artifact. A pull request closed without a merge does not freeze it.
- **An open pull request**: reopening closes it with a comment linking the reopened step, and deletes its branch, so the next execution starts clean.
- **An execution running**: reopening is refused until it ends, and nothing is cancelled. Studio says why.

```yaml
version: 1
id: change
name: Change
reopen:
  roles: [engineering]
steps:
  - id: spec
    # …
  - id: plan
    # …
```

**Steps run through APIs**\
The company's app reaches every step through Studio's APIs, so whoever builds the app decides how it looks.

**What people see in Studio's web app**\
Text that AI writes in read-only fields is shown as formatted Markdown: lists, links, code, bold and italic. The Approve button appears where Studio offers approval, also on a step without skills once the person filled its required inputs. A person sees it only when they hold one of the step's roles and have not approved yet; anyone else sees why they cannot. The artifact's title is shown in its header, and a person may rename it there. The artifact's tags are shown in its header and on its row in the artifacts list. A finished step of the newest flow run offers **Reopen** with a field for the reason to those who may reopen it, and says why to everyone else; the artifact shows a superseded run as such, with who reopened which step and why.

**Comments never create a version**\
Anyone comments on any field, and everyone sees each comment and who wrote it; nobody edits or deletes one. A visual component can also let a person point to a place in what it shows, such as a part of a mockup. Comments are for people to discuss: AI never answers them, and reads them only when it writes a new version.

**How a step finishes**\
A step's rule is a minimum number of people and the roles it requires; a person with several roles counts in each, and a rule with no roles counts anyone. Omitting `rule` means one person and no required roles. All people receive the same fields, not different fields by role. On a step with a skill, a version with any input offers sending answers for review, not approval; once the rule is met, a skill writes the next version in the same step. AI incorporates the submitted answers as read-only fields or asks for more; Studio sets no limit on revision rounds. A version with no inputs offers approval or a request for changes. A step without skills offers approval even with inputs and no revision; the next step receives each counted person's submitted answers separately. Approval by everyone counted once the rule is met finishes the step. Comments remain possible and never create a version by themselves. Every step finishes with a person's approval, and a finished step never changes: reopening it starts a new flow run.

**Nothing discussed is lost**\
The skill receives every version of the step, with its comments, reactions and everyone's inputs, so AI does not repeat a mistake that was already discussed.

**The workspace tells AI what a round is**\
Quatilo hands each round its data: the step, the fields, the history, the files of earlier versions. The words that explain them to AI are the company's: a round text in the workspace, which every round receives before its data, and the skills. A company changes how AI writes by editing those files, never Quatilo's code.

**Only what was approved runs**\
A version reaches the Orchestrator only once people approved it. See [Guarantees](/product/guarantees).

```yaml
version: 1
id: bet
name: Bet
requires: [idea]
steps:
  - id: evidence
    name: Test the riskiest assumption
    skills:
      start: plan-evidence
      revision: revise-evidence
    fields:
      - name: cheapest-test
        component: textarea
        props:
          label: "Cheapest test, and the result that would support or refute the assumption"
        readOnly: true
        required: true
      - name: observed
        component: textarea
        props: { label: What you observed }
        required: true
      - name: verdict
        component: text
        props: { label: "Your verdict: build, stop or reframe" }
        required: true
    rule:
      minPeople: 1
      roles: [product, engineering]
  - id: decision
    name: Decide
    skills:
      start: consolidate-decision
      revision: revise-decision
    session:
      thinking: high
      timeoutSeconds: 1800
    fields:
      - name: divergence
        component: textarea
        props: { label: Where the verdicts agree and diverge }
        readOnly: true
        required: true
      - name: decision
        component: text
        props: { label: "The decision the verdicts support: build, stop or reframe" }
        readOnly: true
        required: true
    rule:
      minPeople: 1
      roles: [product, engineering]
```

## The standard flows

**A cycle of small bets**\
The standard workspace carries one opinion, which each company changes as it sees fit: an idea becomes a small bet, with its hypothesis and its signal declared before anything is built; the bet meets the cheapest evidence and the independent verdicts of the people who decide; only then does it become a thin spec and a plan; and once it runs in production, its result is read against what was declared. Four flows carry it, each requiring the one before, and a fifth is a short lane for bugs. Every step finishes with people's approval, and stopping is a normal outcome.

```mermaid
flowchart LR
  idea["idea<br/>register, frame"] --> bet["bet<br/>evidence, decision"]
  bet --> change["change<br/>spec, plan"]
  change --> learning["learning<br/>read"]
  learning -. next bets .-> idea
  fix["fix<br/>describe, plan"]
```

**`idea`: people write first**\
In `register`, people write what they see, for whom, the evidence they have and how strong it is, each in their own input, before any AI writes, so the AI's text does not anchor theirs. A skill structures and judges their answers before they approve the version. In `frame`, AI turns the approved content into a bet card: the problem, who has it, the evidence and its strength, the hypothesis in three parts, we believe, will result in and we will know when, the riskiest assumption, the appetite and the non-goals; it may ask questions. A product person approves each step.

**`bet`: evidence, then a decision**\
In `evidence`, AI proposes the cheapest test of the riskiest assumption and its materials, and makes no recommendation. After the test, each person records what they observed and their verdict, build, stop or reframe, while no one sees the others'. Only in `decision` does AI consolidate: the evidence against the hypothesis, where the verdicts agree and diverge, and the decision they support. Product and engineering approve, so an approval of `decision` means agreeing with the decision recorded.

**`change`: a thin spec, then a plan**\
A person starts `change` when the decision is to build. Its spec is thin and frozen once approved: what changes for people, the primary metric with the value that confirms the hypothesis, the guardrails, the rollback threshold, the observation window, acceptance examples written with MUST and MUST NOT, non-goals, irreversible effects with who acts if each goes wrong, and the experiment; product and engineering approve it. The plan is proportional to the spec and names the services it touches and its risk flags, such as auth, personal data or money; an engineer approves it.

The spec and its machine-readable launch definition are approved together as one immutable version; [Orchestrator](/architecture/orchestrator#production) describes how the launch follows it. A workspace's holdout is global and long-lived, distinct from an experiment's control group; promotion excludes it.

**`learning`: the result against what was declared**\
After the observation window, people first record the measured result and their own reading; then AI writes the reading against the thresholds the spec froze: confirmed, refuted or inconclusive, what changes because of it, and the next bets, each citing the artifact it came from. A product person approves it.

**`fix`: a short lane**\
A bug needs no bet, but it still names the metric that shows it. A person describes the bug and its metric; AI plans the fix with its likely cause, the value of the metric that shows it worked, the rollback, the services and the risk flags; an engineer approves it. Its artifact carries the tag `hotfix` from the start, so an app can tell a fix from long-term work.

**Allowed words in text fields**\
A verdict, a decision and an outcome are text fields whose label lists the allowed words: the skills read a person's verdict by its meaning, and write a decision or an outcome as exactly one of those words.

## Executions

**Steps with no people in the middle**\
An execution defines how the Orchestrator executes a change once people approved its plan, in steps that finish by their result, never by a person's approval. The first step usually runs the implementation plan: an AI session with a skill, which may test its own work. Later steps work on the same code, each in an isolated environment, and validate it with a skill, such as the project's own tests run by an AI session: when it passes, the code is validated. The checks each repository runs on its pull request, such as its CI, complement that step.

A session can inspect the app it starts in a browser when its step declares a [session preview](/architecture/runner#session-previews).

**Variables for an execution**\
An execution may name environment variables for its session steps. A session step without its own list inherits the execution's list; a step with a list replaces it completely, and an empty list receives none. The workspace names variables, not values. Every step receives values from its own Quatilo environment's vault.

**A failing validation goes back by itself**\
A step that fails its validation sends the execution back to the step it names, with what failed, up to a limit it declares, and nothing is discarded.

**Files follow the execution**\
Files a session produces are available to later sessions of the same execution run, including a step reached again after a return. The company's skills decide what the files mean and how to use them. A new execution run starts without the earlier run's files.

**When things go wrong, cancel and start clean**\
When a step ends needing something it lacks, such as a decision, when the limit is exhausted, or when a person decides so, the execution is cancelled and shows why on the artifact. People then add the missing context in the flow that started the implementation, or improve the harness, and a person holding one of the roles the execution names runs it again, with a note of what was missing that the session receives: by default from scratch, discarding what was implemented, or, as the other option, from where its branch stands. While a company learns its harness, this is expected to be the most used of the two. Studio offers this rerun on any execution that is not running, whether it succeeded, failed or was cancelled, to the same people: those holding one of the roles the execution names. From scratch starts a new execution with a new execution id, reusing no earlier files or branch, and the earlier execution's record stays as it was. From where it stands keeps the same execution id and the artifact's branch with the code already implemented, as a revision of what exists. Either way it uses the same inputs as the original. Studio shows the latest execution run open, with the earlier ones collapsed and the reason each ended, such as cancelled by the limit or run again by whom and with which note. The rerun action sits beside the latest run. Before a person runs it from scratch, Studio warns that the branch is rebuilt and the code of the open pull request is replaced, and it confirms only when the new run starts. After approval, Studio shows the real state of the merge, such as waiting for approval on the code host, open, merged or closed, also when a person merged or closed the pull request on the code host.

**Progress of a change**\
Studio shows the stages of a change, from the idea to the merge, as pills: green for done, blue for the current stage only, and grey for those not reached yet. When an execution is run again, the stages after it return to grey and the current stage is the execution.

**Code moves through Git, across repositories**\
A change may touch several repositories, each declared in `services/`. Every step works on one branch per artifact, the same in every repository, and the change reaches `main` through pull requests that a `merge` step of the execution merges once every repository's conditions pass, including any reviews required under [Guarantees](/product/guarantees). [Orchestrator](/architecture/orchestrator) describes how.

For an execution that launches a change, declare `rollout: true` on the flow step writing the spec and select that step with `rollout: { flow, step }` in the execution. Name the people responsible for a held merge through the execution's `restart.roles`. They see its reason in Studio and find the artifact under Needs me.

```yaml
# Illustration: the format is not decided.
version: 1
id: implement
name: Implement the approved plan
restart:
  roles: [engineering]
steps:
  - id: implement
    session:
      skill: implement-plan
      thinking: high
      contextLimit: 200000
  - id: validate
    session:
      skill: run-project-tests
      model: provider/model-b
      contextLimit: 100000
    onFail: { backTo: implement, max: 3 }
  - id: merge
    merge: {}
    onFail: { backTo: implement }
```

**Pull requests read like a person wrote them**\
A pull request is titled with the artifact's title, which is also the commit message when the service merges by squash. An execution may map the artifact's tags to a title prefix under `pullRequest.titlePrefixes`, such as `hotfix` to `fix:`; when several of the artifact's tags have one, the first tag in alphabetical order wins. Its description has a summary of the change, written by the session when it finishes, links to the artifact and to the approved versions it implements, such as the spec and the plan, the checks the session ran, and, in its footer, the execution run and the step's attempt. Each later session that writes a summary, such as the validation, writes the description again. The links point to the Studio web app at the address `QUATILO_STUDIO_WEB_URL` gives in the workspace's `.env`; without it, the description names the artifact and the versions without links.

```yaml
pullRequest:
  titlePrefixes:
    feature: "feat:"
    hotfix: "fix:"
```

A session writes its summary and checks to `pull-request.json` in its output folder, as [Runner](/architecture/runner#code-sessions) describes; the company's skills say what to put there.

**When to check, what to check**\
The execution says when to check and what to do with the result; each service says what is always checked for it, such as errors and P99 latency; the spec says what is checked only for this change, such as a product metric and an experiment people approve with it.

## Variables and secrets

**Scripts and capability plugins**\
Scripts serve the company's own execution work. Capability plugins provide the defined deployment, flag, experiment, metric and alert operations the Orchestrator needs for its decisions; the code host has its own port.

**A contract in, a contract out**\
Every script receives a well-defined input and returns a well-defined output. The Orchestrator runs each script in its own environment, with only the variables the script declares, waits for it and reads what it returns.

**Managing the vault**\
A person authorized for the environment uses the `quatilo` CLI to add, replace or remove a value and list names without revealing values. Revealing a value requires separate authorization and explicit confirmation. Vault access and delivery are recorded without the values. Different Quatilo environments have separate vaults; a workspace cannot fall back to another environment's values.

**Script and component secrets**\
Script secrets and component configuration remain in the workspace's unversioned `.env`, which its `.gitignore` names. Each script receives only the variables it declares. AI provider and code-host credentials remain separate, as [Runner](/architecture/runner#rules-it-keeps) and [Orchestrator](/architecture/orchestrator#merge) describe.
