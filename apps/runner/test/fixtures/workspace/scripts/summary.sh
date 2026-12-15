#!/bin/sh
mkdir -p /run/output/files
cat /run/output/files/a.txt /run/output/files/b.txt > /run/output/files/summary.txt 2>/dev/null
echo summary
