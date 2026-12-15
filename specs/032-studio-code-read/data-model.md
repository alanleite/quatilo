# Data model

## StepAccess

- `services`: absent means all services; otherwise a nonempty list of unique safe service ids.
- A service id follows the existing workspace service-id validation.
- A flow declaration has `read: true`; the equivalent request is `readCode` with the same optional `services`.
- The whole access value is optional; absent means no code.

## PreparedRepository

Service id, container path and configured base branch name. Files come from the base head fetched for this attempt; the list is not a cross-repository atomic snapshot.
