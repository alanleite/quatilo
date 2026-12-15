---
name: orchestrate-wait
description: Start two subagents at the same time that wait a long time.
---
In ONE response, start both subagents at the same time with the subagent tool, two subagent calls in the same response:
- agent `child-a` with the prompt: Run `sh /run/workspace/scripts/wait.sh 600`
- agent `child-b` with the prompt: Run `sh /run/workspace/scripts/wait.sh 600`
Then reply done.
