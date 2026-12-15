# Data model: The Studio web app

The app stores nothing but the session in the browser. These are the values its domain decides on; the API's bodies are those of [spec 007's API contract](../007-studio/contracts/api.md) with [`step.fields`](./contracts/api-change.md).

## Session

`{ token, username, expiresAt }`, from `POST /sessions`, kept in `localStorage` under `quatilo.session`. Forgotten on sign-out, on any `unauthenticated` answer, and when `expiresAt` has passed at load.

## Route

One of `sign-in`, `artifacts`, `artifact { id }`, `step { flowRun, step }`, `version { flowRun, step, number }`, parsed from and formatted to the hash. An unknown hash is `artifacts`.

## Artifact row

The artifact's name is the flow of its first flow run and the first eight characters of its id, or those characters alone when it has no flow run; its creator, its creation time, and the flow run going with its current step, or the last flow run's state.

## Field view

From a version's field: `name`, `label` (`props.label` when it is a non-empty string, else `name`), `component`, `known` (whether the component map holds it), `readOnly`, `required`, `added` (not in `step.fields`), `value` (read-only fields), `input` (the caller's own value; only for inputs). A `placeholder` and a `maxLength` from props when their types fit.

## Draft

For each input the person changed and has not saved: the version it was typed on, the text typed, and the parsed value or a problem (`Not a number`). An empty text is the value `null`, which clears the input. A `number` input accepts a decimal number: an optional minus sign, digits, and optionally a point and more digits, such as `12`, `-3` or `2.5`; anything else, such as `1e3`, `0x10` or `Infinity`, is not a number. A draft whose version is not the current one is dropped when the step is read again and never saved; the page shows its text once, so the person can copy it.

## Step page

From the step response, the artifact and the drafts:

- **Header**: the step's name, its place in the flow run ("Step 2 of 3"), the flow's name, and a tag: the version number and the state.
- **Banner**: `waiting` ("Waits for the previous step"), `writing` (AI is writing version n, attempt k of 3), `failed` (the round failed, the problems, whether retry is offered), `finished` (approved version n), or none.
- **Sections**: the fields of the shown version, in order: read-only fields first as written, then inputs; added fields marked.
- **Buttons**: on an open step, `approve` and `request-revision`, each enabled or disabled with a note: disabled while a required input is empty or invalid in what the person saved or typed (the note names them), enabled once it is filled, even before it is saved, since Studio lists the reactions in `actions` only after the save; request revision is hidden when `step.skills.revision` is not set. `retry` when `actions` lists it.
- **Files**: the paths and sizes of the shown version's files, and of each history version's.
- **Rule progress**: `counted` of `minPeople`, each role in `roles` with `met` when it is not in `missingRoles`, `met`, and each last reaction: person, reaction, roles, counts, mine.
- **History**: each earlier version's number, its counts of comments and reactions, and, for the finished step, the approved version marked.

## Reaction plan

`{ saves: [{ field, value }], react }` or a refusal naming the invalid inputs: the saves of every changed input of the current version in field order, then the reaction. `performReaction` performs the saves one at a time and reacts only if all were accepted.

## Live state

As the dashboard's: `connecting`, `live`, `stale`, `lost`, with the time of the last message, the retries and when to retry. Silence limit 45 s; waits 1, 2, 4 … 30 s. The label: `Live`, `Connecting…`, `No updates for N s · reconnecting`, `No connection · trying again`. Each time the stream opens, the page reads what it shows again.

## Session handling

The stored session is read at load and dropped when `expiresAt` has passed or it cannot be read. A refused sign-in says the username or password is wrong only for `unauthenticated`, and says Studio does not answer for `unreachable`. Every call goes through one wrapper that, on `unauthenticated`, forgets the session and returns to sign-in with "Your session ended".

## Refusal

`{ status, code, message, problems }` from the API, or `{ status: 0, code: "unreachable" }`. Each code of the API contract has a sentence in plain English; an unknown code shows Studio's message.
