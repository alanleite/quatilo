---
pageClass: entries-page
---

# People and roles

Quatilo brings people with different expertise into the same decisions. Each company defines its people and their roles, such as engineering, product or design, in the `teams/` folder of the [workspace](/product/workspace): each person's email, name, username and roles. A person can have several roles.

## People

**Contributors**\
Anyone who brings a critical point to a decision: product, design, data, business, engineering. They start flows, fill their inputs, such as an open field for an idea, and comment on any field of a version, where everyone sees what they wrote. Their comments never create a version by themselves.

**Approvers**\
The people whose reactions count on a step: those with one of its roles, or anyone when it requires none. Each flow step's rule says how many people must react and which roles it requires; a person with several roles counts in each. For the plan, a company might require one engineer. People send answers for review or approve a version as [Workspace](/product/workspace#flows) describes. Anyone may react, but a reaction from someone without one of the required roles stays visible and does not count.

**Engineers**\
They design the architecture and the harness, and evolve the workspace: agentic flows as executions, scripts and skills. They do not review generated code, except for a critical change as defined in [Guarantees](/product/guarantees): when the code comes out wrong, or AI could not build it, they fix the harness, such as a skill, an execution, a test or a metric, never the generated code.

**Flow designers**\
They write the company's flows, kept as files in the workspace: steps, their fields and which are inputs, the skills that write their versions, and how many people from which roles approve each step.

**Platform operators**\
They run Quatilo in the company's infrastructure, install it on each machine from a versioned bundle and upgrade each installation with one command, as [Distribution and upgrade](/architecture/distribution) describes, create people's accounts and replace their passwords, update the workspace folder, and manage integrations, AI providers and vault values for the environments they administer. Script secrets are managed as [Workspace](/product/workspace#variables-and-secrets) describes.

## AI

**Agents**\
Not people, but part of every flow. They write artifacts, research, implement and verify, always within the access they were given. They never approve.
