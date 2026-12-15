# Research: Workspace links

## Decision

Use the filesystem device and inode of each `.env` or `.env.*` target at any
depth, omit matching files and all symbolic links, and refuse a credentials
folder containing named environment files, aliases or symbolic links.

## Evidence

The original implementation compared only the root `.env` inode. A disposable
disk probe reproduced a hard link to `.env.local` in the resulting copy. The
existing disk contract test passed before adding this case. With the case added,
it failed on `local-alias`, confirming the regression test catches the leak.

## Alternatives

Excluding all multiply linked files would also protect hard-linked aliases but
would silently remove unrelated workspace files. Following symbolic links adds
external paths and cycles, so omit them instead.
