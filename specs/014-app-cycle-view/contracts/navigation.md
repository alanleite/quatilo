# Contract: the navigation file and the routes

## The navigation file

`apps/studio-web/src/adapters/page/navigation.json`, edited by the company that copies the app and bundled as text when the app's server builds the page; the app parses it, so a file that is not valid JSON falls back like any other problem. Studio never reads it, and it is not part of the workspace.

```json
{
  "version": 1,
  "primaryAction": { "label": "New idea", "flow": "idea" },
  "title": { "flow": "idea", "step": "register" },
  "journey": ["idea", "bet", "change", "learning"],
  "stages": [
    {
      "id": "ideation",
      "label": "Ideation",
      "intro": "Ideas registered and framed as small bets.",
      "sections": [{ "id": "ideas", "label": "Ideas", "flows": ["idea"] }],
      "board": [
        { "flow": "idea", "step": "register" },
        { "flow": "idea", "step": "frame" }
      ]
    },
    {
      "id": "downstream",
      "label": "Downstream",
      "coming": "Execution and production come with the Orchestrator."
    }
  ],
  "meters": [{ "flow": "change", "step": "spec", "maxWords": 500 }]
}
```

| Key | Required | Meaning |
| --- | -------- | ------- |
| `version` | yes | `1` |
| `primaryAction` | no | `{ label, flow }`: the sidebar's button, which starts `flow` on a new artifact; shown only when `flow` requires none |
| `title` | no | `{ flow, step, field? }`: where an artifact's title comes from; without `field`, the step's first declared field |
| `journey` | yes | flow ids in the order an artifact goes through them; at least one, each once |
| `stages` | yes | at least one stage, in sidebar order |
| `stages[].id`, `.label` | yes | a unique id of lowercase letters, digits and dashes, and the label shown |
| `stages[].intro` | no | a line under the stage's title |
| `stages[].sections` | no | `[{ id, label, flows }]`: lists of the artifacts whose latest flow is one of `flows`; ids of lowercase letters, digits and dashes, unique in the stage |
| `stages[].board` | no | `[{ flow, step }]`: the board's columns, in order, each pair once; an artifact of the stage at a step the board does not list goes in a column Other steps |
| `stages[].start` | no | `[{ label, flow }]`: buttons on the stage's board that start `flow` on a new artifact; shown only when `flow` requires none |
| `stages[].coming` | no | a text: the stage is shown as coming, with no section, board or count; it excludes the three keys above |
| `meters` | no | `[{ flow, step, maxWords }]`: steps that show the thin-spec meter, with the word limit, a positive integer |

**Matching the workspace.** The app uses the file only when every `flow` it names is a flow `GET /flows` answers, every `step` a step of that flow, and the title's `field` a field that step declares; otherwise it shows the generic screens and Home lists each name that does not match. A key not in the table is a problem too, so a typo never passes silently, and so is a flow named by two stages, since an artifact is in the stage of its latest flow.

## Routes

| Hash | Screen |
| ---- | ------ |
| `#/` | Home: the cycle in cycle mode, the artifacts list in generic mode |
| `#/artifacts` | All artifacts, with the form that starts a flow on a new artifact |
| `#/stages/{stage}` | The stage's board |
| `#/stages/{stage}/{section}` | One section of a stage |
| `#/how-it-works` | How it works |
| `#/artifacts/{id}` | An artifact: its journey in cycle mode, today's view in generic mode |
| `#/flow-runs/{id}/steps/{step}` and `…/versions/{n}` | As today |
| `#/sign-in` | As today |

Anything else is Home. A stage or section the file does not have shows Home's text that it does not exist.
