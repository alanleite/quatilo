# Specification Analysis

## Review round 1: artifact review of spec 062

| Model | Session | Dispatched (UTC) | Started (UTC) | Finished (UTC) |
| --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d88a5fdadffeXC9o6FWJ8UrN1z` | 01:38:11 | 01:38:39 | 01:39:00 |
| `claude-agent/sonnet` | `ses_d88a5fdabffeVweqBpOjyrxdY9` | 01:38:11 | 01:38:39 | 01:38:39 (reported) |

| Scope | Severity | Finding | Decision |
| --- | --- | --- | --- |
| In scope | Blocker | Sol: T012 placed `parse5` in the domain, which permits only Zod and the contracts package. | Moved parsing to the existing page adapter in the plan and T012. |
| In scope | Medium | Sonnet: preview policy, file matching, viewport and schema subset were underspecified. | Made approved constraints explicit in the plan, contract, research and tasks. |
| In scope | Low | Sonnet: ambiguous file naming, draft wording and missing test cases. | Aligned the terminology, tests and server-driven write controls. |
| Out of scope | | Sonnet: HTML size/charset and anchor depth restrictions. | Record as follow-ups. |

Verdict: fixed and reran the artifact review. `bun run check` passed on the amended scope (2,774 tests; 19.1 s).

## Review round 2: artifact review of spec 062

| Model | Session | Dispatched (UTC) | Started (UTC) | Finished (UTC) |
| --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d88a2f865ffevmkJ4YiP6M84Kd` | 01:41:31 | 01:41:59 | 01:42:37 |
| `claude-agent/sonnet` | `ses_d88a2f860ffeqqi0kWME5YBYy1` | 01:41:31 | 01:41:58 | Not independently recorded |

| Scope | Severity | Finding | Decision |
| --- | --- | --- | --- |
| In scope | Medium | Both: JSONB rejects NUL and unpaired surrogates in strings. | Stated the refusal and added boundary tests to T003 and T007. |
| In scope | Medium | Sonnet: stored descriptor, validation without rewriting, required values and snapshot coverage. | Identified the stored shape, kept the original JSON and made test cases explicit. |
| In scope | Medium | Sonnet: CSP placement and isolation test inputs. | Clarified the document policy and the negative cases T012 must cover. |
| In scope | Low | Sonnet: viewport and anchor wording, old pins and composition across versions. | Aligned wording and named the relevant tests. |
| Out of scope | | Sonnet: preview size, count limits and schema-valued `additionalProperties`. | Record as follow-ups. Keyboard-operable placement stays an ordinary UI control requirement. |

Verdict: pass; no remaining blocker or high findings. The changes clarify existing behavior without expanding the approved design.

## Coverage

| Requirement | Implementing tasks |
| --- | --- |
| FR-001, FR-002 / SC-001 | T003, T004, T006 |
| FR-003, FR-004 / SC-002 | T002, T007–T010 |
| FR-005 / SC-004 | T011–T013, T015 |
| FR-006 / SC-003 | T009, T012, T013, T015 |
| FR-007 | T004, T005, T013, T014 |

`RecordedField.valueType` is covered by T004, `Comment.anchor` by T008 and `MockupField.value` and `MockupPoint.data` by T012. The checks and independent failure controls are T006, T010 and T015–T017. No unresolved specification questions or constitution exceptions.
