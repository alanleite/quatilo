# Data model: Resolve a stopped execution

`execution-run.resolution-requested` is a Studio fact carrying execution run,
execution, roles and trimmed note; its envelope records artifact, person and
time. The Orchestrator writes `execution-run.resolved`, carrying the matching
run and request fact id, atomically with the stopped-to-cancelled transition.
For a rejected request it instead records `execution-run.resolution-rejected`
with the request id and reason, leaving the run stopped and permitting another
request. The facts do not assert the external merge outcome. Activity shows the stop
reason and resolution note, person and time; both remain in history.
