#!/bin/sh
set -eu
mkdir -p /run/output/files
find /run/versions -path '*/library/*/reference.png' -exec sha256sum {} \; | cut -d ' ' -f 1 | sort -u > /run/output/files/library-hash.txt
printf '{"outcome":"done"}\n' > /run/output/files/outcome.json
