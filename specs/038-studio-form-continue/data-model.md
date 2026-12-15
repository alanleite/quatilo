# Data model

- **Step declaration**: fields, optional skills and the resolved effective rule.
  Missing rule resolves to one
  person, no roles; an explicit rule keeps its existing values. `minPeople`
  below one remains invalid. A skill-free step may declare read-only fields;
  a step with a skill continues to require the revision skill.
- **Flow snapshot**: the resolved rule remains with the flow run after start,
  independent of later workspace edits.
- **Reaction**: existing person, version, approval or revision decision, roles,
  count status and submitted input snapshot. Editing a draft does not change a
  recorded snapshot; a new approval replaces that person's prior snapshot.
  No new reaction kind is needed.
- **Finished skill-free step**: its version and each counted approver's latest
  approval snapshot; all are immutable. A non-counting reaction remains an
  audit record but must not become counted submitted form data.
- **Transitions**: Studio records the initial version from the declared fields;
  a skill-free step starts open, accepts valid approvals and finishes after its
  effective rule is met; no revision or round. Skill-driven
  steps retain existing input-review transitions. Missing rule changes only
  the effective rule, not the reaction's meaning.
