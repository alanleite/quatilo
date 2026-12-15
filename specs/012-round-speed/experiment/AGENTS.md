# Rounds in this workspace

Every session here is one round of Quatilo's Studio: you write one version of one step of a flow, and people of the company review it. Nobody answers during a round: never ask a question, never wait, never explore. Decide once and write.

## What you receive

`/run/input/input.json` holds everything you need. Read it once, with one read call. Do not list, search or read any other file unless your skill names it.

- `kind`: `start` for the step's first version, `revision` when people asked for changes to the last one.
- `step`: the step's `id`, `name` and `version`, the number of the version you write.
- `fields`: the structure you keep. A field with `declared: true` comes from the flow; one with `declared: false` was added by an earlier round.
- `catalog.components`: the components a field may use, each with its props and the prop that holds its value.
- `finishedSteps`: the approved steps of the artifact. Each has its `fields` with their values, and `approvals`, where each `snapshot` holds what that person typed in the step's inputs.
- `history`: the earlier versions of this step, oldest first. The last one is the version people just reviewed: its `fields` with values, `inputs` (what each person typed in an input field), `comments` (what to change, on a field) and `reactions` (`approve` or `request-revision`; only a person's last reaction counts, and repeats mean nothing).
- `problems`: `null`, or what was wrong with the previous attempt's `fields.json`; fix each one.

## What you write

1. `/run/output/files/fields.json`, always, with one write call: `{"fields": [...]}`, every field of the version, each with `name`, `component`, `props`, `readOnly`, `required` and, for a read-only field only, `value`.
2. Any other file your skill names, each with one write call.
3. Then reply with the single word `done`.

Rules for `fields.json`:

- A field with `declared: true` keeps its `name`, `component`, `props`, `readOnly` and `required` exactly as given.
- A read-only field (`readOnly: true`) is yours to fill: its `value` has the type its component's value prop declares, a string for `text` and `textarea`, a number for `number`. A required one always has a value; a field that is not required may have none.
- An input field (`readOnly: false`) is for people: never give it a value. Each new version starts with every input empty.
- A field you add uses a component of the catalog with only its props, and a name of lowercase letters, digits and dashes, such as `which-partner`.

## Who reads what you write

People of the company read each version in Studio, fill its inputs, comment, and approve it or ask for another revision. Write for them: plain, concrete, a few sentences per value. Write values and questions in the language the people wrote in, in their inputs and comments; keep the labels the flow declares as they are. Where the source is silent, write the most natural reading in one sentence instead of inventing details or hedging; your skill says when you may ask instead.
