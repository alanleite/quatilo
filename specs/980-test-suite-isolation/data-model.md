# Suite classification

A discovered test file is an integration test when its path contains an
`integration` directory; otherwise it is synthetic. The two sets are disjoint
and their union is the discovered test set. A file may not be silently omitted.

The integration command needs the existing Docker-backed database and scripted
session environment. The synthetic command needs neither.
