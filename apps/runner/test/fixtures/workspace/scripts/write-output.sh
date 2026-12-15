#!/bin/sh
set -e
mkdir -p /run/output/files/images
printf '# Spec\n\nWritten by the test workspace.\n' > /run/output/files/spec.md
printf 'flow\n' > /run/output/files/images/flow.txt
printf '{"ignored":true}\n' > /run/output/fields.json
echo written
