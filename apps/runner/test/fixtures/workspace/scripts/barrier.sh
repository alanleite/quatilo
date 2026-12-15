#!/bin/sh
# Marks this child started and waits up to 60 seconds for the other child.
me=$1; other=$2
mkdir -p /tmp/barrier; touch "/tmp/barrier/$me"
i=0
while [ ! -f "/tmp/barrier/$other" ] && [ "$i" -lt 60 ]; do sleep 1; i=$((i + 1)); done
mkdir -p /run/output/files
if [ -f "/tmp/barrier/$other" ]; then result="met"; else result="alone"; fi
echo "$result $me $other" > "/run/output/files/$me.txt"
echo "$result $me $other"
