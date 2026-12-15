# Diagnosis: where a Studio round spends its time

Spec 012, before any change. Sources: the staging evidence, kept outside the repository
(read-only; rounds `ad50b1cf`, `dd8f07e0`, `93b0d5a0`, `a74074a2`, all `opencode-go/glm-5.4`,
default reasoning), probes against the pinned OpenCode 2.4.5 image on the maintainer's machine, and
`scripts/time-rounds.ts` through a real `quatilo up` on the same machine.

## 1. What a round sends, by author

One user message reaches the model, after OpenCode's own system prompt.

| Part | Author | Where it comes from |
| --- | --- | --- |
| System prompt, about 5,100 tokens: the `build` agent's prompt, tool definitions, environment, the list of skills | OpenCode | The image; the workspace may add `AGENTS.md` and `instructions` (verified: a workspace `AGENTS.md` reaches the model) |
| Instructions, 8 sentences | Studio's code | `apps/studio/src/domain/round.ts`, `instructions()` |
| `<skill_content>` wrapper: `# Skill: <id>`, base directory, "file list is sampled", `<skill_files>` | OpenCode | Added around the skill the Runner names |
| Skill body | The workspace | `.opencode/skills/<skill>/SKILL.md` |
| The request | Data, from Studio | `/run/input/input.json`, a file the model must read with a tool call |
| Earlier versions' files | Data, from the content store | `/run/versions/<name>/<path>`, files the model must find and read |

The Runner adds no text: it creates the session with the request's model and sends
`instructions` with the skill's id, as `docs/architecture/runner.md` says.

Studio's instructions, as sent in round `a74074a2` (spec revision):

```text
You are writing version 2 of the step "Specify the change" of an artifact in Quatilo.
The request is in /run/input/input.json: the catalog of components, the step's current fields, the finished steps of the artifact with the approvals of each, the history of this step with every comment, reaction and input, and, when not null, the problems of the previous attempt's result.
The files of earlier versions are under /run/versions/<name>/, named as the input lists them.
Follow your skill.
Write /run/output/files/fields.json as {"fields": [...]}: the complete structure of the version's fields, each with name, component, props, readOnly, required and, only for a read-only field, value.
Keep every field marked declared with the same component, props, readOnly and required; keep, change or drop the others as you see fit; add fields only with components of the catalog, with only their props.
A field's name has 1 to 64 lowercase letters, digits and dashes and starts with a letter or digit, such as which-partner.
Give every required read-only field a value of its component's value type. When problems is not null, fix each one.
```

The skill `revise-spec`, as the workspace had it:

```text
Read the history: the comments and revision requests of the latest version say what to change. Rewrite the fields and /run/output/files/spec.md accordingly.

Work fast: read /run/input/input.json once, then write /run/output/files/fields.json in one write, as the instructions describe, and reply done. Keep each value to a few sentences.
```

The skill `shape-idea` (round `ad50b1cf`, idea start):

```text
Read the idea from the finished step `describe`: the approvals' snapshots hold what each person wrote. Fill `problem`, `audience` and `value` with what the idea says. When something important is unclear, add up to two input fields (component `text`, `readOnly: false`, `required: true`) whose `props.label` asks the question.

Work fast: read /run/input/input.json once, then write /run/output/files/fields.json in one write, as the instructions describe, and reply done. Keep each value to a few sentences.
```

Two gaps in the data: "named as the input lists them" points to file names the input does not
carry (it names each version, never its files), so the model lists folders to find them; and
nothing says who reads the result, that nobody answers during a round, or that a new version
starts with every input empty.

## 2. What the model thought about

Reading the reasoning of the two long writing turns (`ad50b1cf` turn 2, 6,267 tokens;
`a74074a2` turns 2 and 5, 6,239 and 4,698 tokens). Shares are rough, by length of text.

| Topic | Share | Source of the ambiguity |
| --- | --- | --- |
| Which language to write in: the labels are English, the people wrote Portuguese, v1 was English; decided, then reopened in the next turn | ~15% | Nobody says: skill or workspace text |
| What to do with an input field of the last version once answered (keep, drop, freeze as read-only), and whether a new version keeps people's inputs | ~20% (revision) | Skill (`revise-spec` is silent; `reshape-idea` says drop) and missing context (inputs start empty) |
| Whether to write `spec.md`: the skill says rewrite it, then "write fields.json in one write" | ~10% (revision), plus two exploring turns | Skill text contradicts itself |
| Where the earlier files are and what they hold: `ls`, `cat`, read | 3 turns of 6 (revision); 7 turns of 10 (`93b0d5a0`) | Data: file names missing; instruction points to them |
| How to read the history: two identical revision requests, an approver who typed "ok!" in the input, order of events | ~15% (revision) | Data: repeated reactions (fixed by spec 011); no description of what a reaction means |
| Whether a non-required read-only field gets a value; what "only for a read-only field, value" means | ~5% | Studio's instruction wording |
| What to write when the source is sparse: invent, hedge, or say "not stated"; how much to hedge | ~25% (idea start) | Skill: no guidance on sparse input |
| Which questions to ask and how to phrase them, names, one or two | ~20% (idea start) | Skill: "when something important is unclear" leaves the threshold open |
| Who will judge the output ("the evaluator") | ~5% | Missing context: nothing says people review it in Studio |
| Drafting and polishing the values themselves | ~15% | The work itself |

Most of the thinking resolves ambiguity the text leaves, not the writing.

## 3. Experiment: only the workspace's text changes

Same code (main 221dee9), same model (`opencode-go/glm-5.4`, default reasoning), through
`scripts/time-rounds.ts` and a real `quatilo up` on the maintainer's machine. "Before" is `examples/workspace` with
staging's `studio.yaml` and `opencode.json`. "After" adds a workspace `AGENTS.md` that explains
a round (what the request holds, what to write, who reads it, the language rule) and rewrites
the six skills to say exactly which part of the request to read, what each field holds, when to
ask, and which files to write. Each iteration runs three rounds: `shape` start, `spec` start and
`spec` revision.

Three iterations each (before: 53 paid requests; after: 28, plus 10 for one iteration whose
evidence was kept to read the reasoning):

| Round | Before: median (range) | After: median (range) | Turns before → after | Reasoning tokens, median |
| --- | --- | --- | --- | --- |
| `shape` start | 43 s (22–58) | 30 s (26–33) | 4, 4, 3 → 3, 3, 3 | 3,220 → 1,295 |
| `spec` start | 84 s (64–123) | 46 s (33–52) | 8, 10, 4 → 3, 3, 3 | 6,693 → 2,695 |
| `spec` revision | 103 s (50–119) | 60 s (54–65) | 6, 8, 6 → 3, 3, 4 | 7,344 → 5,293 |

After the rewrite every round takes the minimum the current code allows: read `input.json`,
write the files, answer `done`. The spread shrinks too. What the remaining reasoning is about,
from the kept evidence: mostly drafting the values (the work), and new small doubts the
rewritten text itself created: whether a literal the skill quotes ("Not estimated.") follows
the language rule, and whether to read another skill that `revise-spec` refers to (one round
did, the fourth turn). Each literal or cross-reference in a skill is a question the model
stops to answer.

## 4. Other measured costs

- First token inside OpenCode on the maintainer's machine: 1.7 to 6.4 s per turn across 39 turns, most near
  2 s, with runs of 4 to 6 s in some sessions. Staging's direct call took about 2 s. Where the
  extra seconds go (OpenCode, the provider's load at that moment, the machine) is not yet
  measured; with three turns a round, it is at most about 10 s of a round.
- Fixed waits per round on the maintainer's machine: claim to instructions sent 2.5 to 2.7 s (container start,
  OpenCode readiness polled every 500 ms and held stable 500 ms); last answer to the attempt's
  end 1.4 to 2.3 s (two finished snapshots one second apart, evidence, removal); queue claim and
  Studio's recording under 0.1 s.
- Reasoning effort: OpenCode 2.4.5 offers `low`, `high` and `max` variants for `glm-5.4`. One
  probe with `low` on the shape round gave 1 reasoning token and 9 s; it changes the model's
  behaviour and is not this spec's lever.
