#!/bin/sh
# A code session's edit (spec 015): one file in the web service's working
# tree, and the outcome file the Orchestrator reads, which the Runner passes on.
set -e
printf 'edited by the session\n' > /run/repos/web/edited.txt
mkdir -p /run/output/files
printf '{"outcome":"done","reason":"edited one file"}\n' > /run/output/files/outcome.json
echo edited
