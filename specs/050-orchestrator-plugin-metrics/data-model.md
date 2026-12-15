# Data model: Metrics provider

## MetricRequest

- `metric`, `service`, `environment`: nonempty stable names; equality is exact.
- `windowStart`, `windowEnd`: valid UTC ISO instants, with start strictly earlier than end.

## Observation

- `metric`, `service`, `environment`, `windowStart`, `windowEnd`: exactly the requested identity.
- `value`: finite number, including zero only when explicitly observed.
- `source`: nonempty origin identifier.
- `observedAt`: valid UTC ISO instant; the host holds future or too-old observations against its post-response Clock and the caller's `maxAgeMs`.

## Scenario

- `observation`: one valid Observation.
- `availableAt`: valid UTC ISO instant; before this instant the observation is absent. Equal is available.
- The requested identity has at most one matching scenario; duplicate matches are rejected instead of selecting arbitrarily. Unrelated entries do not change a reading.
- The disk fixture file supplies simulated time; tests replace it outside the workspace and the plugin only reads it. The mock receives time as declared environment data; the fake takes it as a parameter. The host's evaluation Clock is independent.
- An unknown fixture is represented explicitly and fails without returning an observation.

Unknown, missing, invalid and delayed outcomes never acquire a fabricated Observation. The base host maps failures to typed holds or refusals; the later release flow owns facts and human notification.
