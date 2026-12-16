#!/bin/sh
# A code session's edit (spec 015): one file in the web service's working
# tree, the outcome file the Orchestrator reads, which the Runner passes on,
# and the pull request's summary and checks (spec 110).
set -e
printf 'edited by the session\n' > /run/repos/web/edited.txt
mkdir -p /run/output/files
printf '{"outcome":"done","reason":"edited one file"}\n' > /run/output/files/outcome.json
printf '{"summary":"Adds `edited.txt` to the web service.","checks":["sh edit-repos.sh: exit 0"]}\n' > /run/output/files/pull-request.json
echo edited
