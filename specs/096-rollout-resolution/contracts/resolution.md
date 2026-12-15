# Resolution contract

`POST /artifacts/{artifact}/execution-runs/{run}/resolve` continues to accept a nonblank `note` and return `202 { executionRun }`. A request for a rollout hold points from `execution-run.resolution-requested.causedBy` to the current `execution-rollout.wait-changed` fact. The matching `execution-run.resolved` or `execution-run.resolution-rejected` reply names the request as before. A request whose rollout hold is no longer current is rejected. Neither the endpoint nor the acknowledgement performs a merge or admits a launch. Previously written wait facts remain usable.
