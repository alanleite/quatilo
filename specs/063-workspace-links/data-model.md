# Data model: Workspace links

An environment target is identified by device and inode after resolving a named
environment file. Matching regular files are excluded from the copy. Symbolic
links are excluded. The source workspace is unchanged. Failure to inspect is a
failed copy, not a partial session.
