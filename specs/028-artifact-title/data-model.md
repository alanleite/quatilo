# Data model

## Artifact

- `title`: nullable text; null until a usable value is recorded.
- `titleEditedByPerson`: boolean, initially false, permanently true after an accepted person edit.

## Flow title source

- `title`: optional `{step, field}` reference. It must name a declared step and a declared read-only field whose catalog value is a string. The run keeps its flow copy.
- A string value that is not whitespace-only in the named version becomes the title only when `titleEditedByPerson` is false. The latest usable value from any flow's declared source wins.

## Person title change

- An authenticated person supplies a nonempty title string; whitespace-only values are refused.
- A successful change records a person fact with artifact, new title, actor and time in the same transaction. The first person edit sets the override and records a fact even when the value equals the generated title. Repeating that same title after the override is set is a no-op.

## Execution correlation

- A PR-ready fact's `runId` is the work-item identifier; an earlier execution-step-started activity associates that work item with `executionRun`. No match or multiple distinct execution IDs yields no identifier.
