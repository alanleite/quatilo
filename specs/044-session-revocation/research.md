# Research: Session revocation

## Current behavior

`handleRequest` checks `personOf` before routing every operation except sign-in.
Studio has two authenticated long-lived responses: updates and artifact
activity. Updates does not recheck its token; activity checks once per poll.
The web sign-out only clears client storage. The password command ends all
tokens through the store, and token expiration is checked at lookup.

## Design

Use the existing session store as the authority, with a single-token end
operation for sign-out and the existing all-token operation for password
change. Check the session immediately before every message, including the
initial connection comment, each event in a batch and each keep-alive; also
check idle polls so an idle stream closes. This notices expiration and changes
made by another process without relying on a process-local registry. Clients
recheck through the API after a stream closes: an ordinary disconnect is not
proof of invalidation. Only a 401 proves that the session ended; a network or
server error is not a sign-out.

Alternatives considered: local connection registries cannot alone observe
expiration or password changes in another process. Checking only once per
batch was rejected because a session can end while the batch is being sent.
Checking each activity event costs one session lookup per event.

## Accepted concurrency boundary

The per-message check is the simple mechanism explicitly suggested in the
request, but it does not prove an atomic cutoff: another process may revoke
the token, or time may reach its expiration, between the database lookup and
the enqueue. Nor can the server retract bytes already handed to the network.
The tests can deterministically prove that invalidity observed before a
message prevents it, including between messages in a batch; that is not proof
that no byte is emitted or delivered after an invalidation completes.

The lead accepted this check-before-enqueue boundary on 2026-12-12. No new
protocol is required. Closing connections immediately within the process
that revokes a token is optional when simple.
