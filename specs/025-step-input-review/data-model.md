# Data model

- A version retains its fields and read-only values. Editable declared fields
  may become read-only; component, props and required stay declared.
- A reaction remains the person's decision, roles and submitted snapshot.
- A round writes exactly one version; it has the existing technical attempt
  limit, but Studio imposes no limit on revision rounds.
- No new schema, reaction type or port is required by the proposed design.
