# Fact Reads

The fact store returns ordered stored facts filtered by artifact or flow run in
the caller's transaction. It initializes a named reader at the current end only
if the reader does not already exist, returning its actual position.
Initialization is atomic and idempotent across concurrent initializers.

The Orchestrator history read validates and converts every fact before returning
the prior domain projection. A refusal identifies the invalid fact and is
propagated to the transaction boundary without committing partial effects.
While the fact remains invalid, restarting encounters it again.
The serve process reports the offending fact's identity and refusal, without
the payload, on its error output, then exits. When the refusal concerns history,
the reader's position stays before the triggering fact. A merge watcher
refusal stops the serve process, with validation before any code-host action.
Studio's flow-run projection preserves its prior results.
