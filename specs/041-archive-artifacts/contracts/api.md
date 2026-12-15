# Draft Studio API contract

The existing archive, unarchive and list endpoints remain. An authorized person may archive an artifact whose flow waits for a person when it has no admitted, queued or running work. An archive refused because work or an unapplied result remains returns 409 `artifact-busy`, with a message explaining that work or processing remains. The web app uses the same refusal.

The list endpoint accepts both `?archived=true` and `?archived=false`; absence is equivalent to `false`. Invalid values or a repeated parameter are refused. This corrects the general Studio contract, not the existing API behavior.

An archived artifact remains readable. Flow start, input, comment, reaction, retry, rename and restart requests against it return 409 `artifact-archived` and make no change. Unarchive remains available.

The web action ceases to be busy after success, an API refusal or a rejected request, and presents a useful failure message. Test the actual state transition, not only static markup.
