---
name: orchestrate
description: Start two subagents at the same time, then write a summary.
---
1. In ONE response, start both subagents at the same time with the subagent tool, two subagent calls in the same response:
   - agent `child-a` with the prompt: Run `sh /run/workspace/scripts/barrier.sh a b`
   - agent `child-b` with the prompt: Run `sh /run/workspace/scripts/barrier.sh b a`
2. When both have reported, run `sh /run/workspace/scripts/summary.sh` with the bash tool.
3. Reply done.
