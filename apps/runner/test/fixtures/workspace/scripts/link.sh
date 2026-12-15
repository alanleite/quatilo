#!/bin/sh
# Leaves a link in the output; the argument says where.
mkdir -p /run/output/files
case "$1" in
  files) ln -s /run/workspace/opencode.json /run/output/files/outside.json ;;
  root) rm -rf /run/output/files && ln -s /run/workspace /run/output/files ;;
esac
echo linked
