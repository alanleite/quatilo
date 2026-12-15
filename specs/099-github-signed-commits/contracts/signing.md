# Signed code publication

`services/<name>.yaml` accepts `signedCommits: true` to require GitHub App signing; omitted or `false` uses current publication. A selected service requires the Runner's App credential and a supported GitHub repository; token-file mode cannot sign.

On an opted-in code session the Runner creates detached Git objects via the code host before pushing any repository. It checks the expected blob and tree identities, ordered parents and GitHub's successful verification and then fetches the candidate. An unsupported or unverifiable candidate fails before any artifact branch or PR update. Publication uses one exact lease per repository, never advances an existing signed branch non-fast-forward and leaves any earlier successful pushes in place if a later push fails. On an uncertain signed push the Runner observes the remote head; it accepts only the exact verified candidate as confirmation and does not repeat the write blindly. Ordinary read-only code access is unaffected.

If there is no new commit to sign, the Runner leaves the branch alone and refuses to publish a different prepared head.
