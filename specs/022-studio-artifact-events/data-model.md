# Data model

The Studio-owned projection has one immutable row for each allowlisted artifact fact: its strictly positive global fact order as position, artifact id, and reduced JSON data. Zero is reserved for the empty cursor and is never an event position. The named reader replays from the first fact, inserting the projection and advancing its cursor in the same transaction. Disallowed types produce no row; the reader still advances. Repeated startup resumes from its committed cursor.

Each public event has `position` as a decimal string, `type`, `time`, and `artifact`. Studio events also carry `flowRun`, a username only when the actor is a person, and the fields specified in the API contract. Orchestrator events carry `executionRun` and their selected fields.

The stream queries rows for exactly one artifact strictly after its cursor in ascending order. GET returns the ordered history and its last position, or `"0"` when empty. A client applies each position once and reconnects from the last successfully applied position; transport delivery may repeat after an interrupted connection.
