# Authentication contract

- Existing PAT configurations remain valid and explicit. App mode requires all three fields: decimal App ID, decimal installation ID and an absolute private-key file path. Incomplete and mixed modes fail. With neither mode, preserve existing disabled-code behavior.
- Each component issues and renews its own token; no token or key crosses component boundaries, sessions or persisted work records.
- A provider returns an opaque credential usable for the requested operation, or a safe failure. It refreshes before expiry, coalesces concurrent refreshes and never falls back to a PAT.
- App authentication sends credentials to `https://api.github.com`, the existing explicitly configured loopback stand-in endpoint, and HTTPS repository URLs with hostname exactly `github.com`, default port and no userinfo. It never follows redirects with credentials. App mode rejects remote SSH and accepts local bare repository paths for the existing local Git tests.
- An inaccessible repository, invalid or inaccessible key, malformed response, denied access or unreachable service returns a clear secret-free failure. An uncertain effect is not automatically replayed.
