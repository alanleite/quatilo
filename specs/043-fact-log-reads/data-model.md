# Data Model: Fact Log Reads

No persisted schema changes. A stored fact has the envelope and payload defined
by `packages/contracts`; `readEvent` validates its type and version and
converts supported older versions. The fact's order determines read order.
A reader position names the last handled fact. A refused history read carries
the offending fact's identity and the contract refusal, not a partial result.
