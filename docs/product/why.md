---
pageClass: why-page
---

# Why Quatilo

We are building Quatilo so AI can build autonomously while people focus
on what matters most: deciding together, bringing different critical
points, with clear context, faster.

The Product section describes what Quatilo delivers to a company. How
its code works is in [Architecture](/architecture/decisions), and where
the project stands is in [Status](/status/build).

## What we believe

**Bring people together where it matters**\
AI does the building. People come together at the decisions that shape
it: the idea, the spec, the plan, the launch.

**Nobody reviews generated code**\
Engineers do not read the code AI writes, except for a critical change,
as defined in [Guarantees](/product/guarantees). The harness judges the change by its
impact instead: it isolates the change, tests it on staging, takes it
to production behind a feature flag, measures it, weighs its risk and
rolls it back fast.

**Engineers fix the harness, not the code**\
When the code comes out wrong, or AI could not build it, engineers fix
the harness, such as its skills, flows, tests and metrics, and never
the generated code. Each fix makes every later change better.

**Clear context, faster decisions**\
Quatilo gives people what they need to decide: research, data analysis,
analytics and what was already discussed.

**Experiment faster, safely**\
We want teams to test hypotheses sooner, run more experiments and scale
testing without giving up safety.

**Critical thinking drives discovery**\
The process should push people to question, compare and decide.
That is how new things are discovered.

**Safety comes from deterministic validation**\
Every change is judged by checks and metrics that give the same answer
every time, not by opinion. A missing signal never counts as success.

**Engineers focus on what comes next**\
Engineers invest in architecture, the harness and production impact
instead of reviewing code. Less engineering overhead, work that
scales, and no compromise on quality.

**Each company shapes its own process**\
Quatilo provides the building blocks and the guarantees. Each company
designs its own flow on top of them. We do not impose a methodology.

**Open source and vendor-neutral**\
Quatilo is open source. Our goal is that no company is locked into a
single AI provider or agent runtime. [Releases](/status/releases) says
which providers each release supports.
