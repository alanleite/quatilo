# Data model

A service's optional `signedCommits` flag is part of the read-only workspace and travels with the Runner's prepared repository; Quatilo puts it in neither the work item nor generated repository input. The local staged commit determines an ordered parent list, a tree OID and changed blobs. The signed candidate is a detached code host commit with that tree and those parents. Only the candidate OID goes to the existing push operation; no additional persistent state is required.
