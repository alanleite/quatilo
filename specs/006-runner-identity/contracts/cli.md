# Contract: the Runner's command line and configuration

Changes to `specs/005-runner-postgres/contracts/cli.md`; everything else stays.

## Configuration

`name` is a new optional field: a lowercase DNS label, `a-z`, `0-9` and `-`, 1 to 63 characters, starting and ending with a letter or digit. Without it, the name is the hostname's first label, lowercased. A name that breaks the rule, or a hostname whose first label breaks it once lowercased (such as `Mac_Studio`), is an invalid configuration: exit code 2 for both commands, nothing started.

## `runner serve`

| Exit code | Change |
| --------- | ------ |
| 2 | Also when another `serve` with the same name runs on the machine (the name lock `/tmp/quatilo-runner-<name>.lock` is held), or the name lock cannot be taken, such as when the file is a link or another user's; nothing is cleaned or claimed |

At start, `serve` writes its name and instance on standard error. Before waiting for PostgreSQL, it removes its own leftovers, as data-model.md describes, and writes one line on standard error per removed container, per removed folder and per removal that failed. A failed removal does not change the exit code.

## `runner run-step`

Unchanged, except that its containers and run folders carry its owner with the command `run-step`, which `serve` never removes.

## Facts

As data-model.md lists: every Runner fact's actor is `runner/<name>`; `run.attempt-ended` carries `holder` and each attempt's `holder`.
