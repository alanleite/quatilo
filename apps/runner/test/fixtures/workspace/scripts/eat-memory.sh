#!/bin/sh
# Holds ever more memory until the container's limit kills it.
head -c 4000000000 /dev/zero | tail > /dev/null
echo survived
