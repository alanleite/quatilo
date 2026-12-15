# Data model: Synthetic test harness

This feature introduces no persistent product entities. A test scenario is a finite script selected by fixture inputs: it yields model responses, tool calls or provider errors in a defined order. Unknown selections or exhausted scripts fail the test rather than silently succeeding. Sessions, messages, evidence and usage retain the existing OpenCode and Runner contracts; synthetic usage is not a measure of a real provider.
