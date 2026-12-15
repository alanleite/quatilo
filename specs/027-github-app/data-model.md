# Data model

- **App credentials**: decimal App ID and one decimal installation ID, and an absolute private-key path; mutually exclusive with a fine-grained token. The key is local to each component and never serialized into application results.
- **Installation token**: opaque nonempty token and valid future expiry returned by GitHub. Its cache is process-local and tied to the active credentials and endpoint. Refresh when fewer than 15 minutes remain; reject a newly issued token with fewer than 15 minutes remaining. Backdate JWT `iat` by 60 seconds and set `exp` to 9 minutes after the current time.
- **Credential result**: a usable credential or a safe failure category, never raw errors or secret values in the failure.
- **Repository**: a declared service repository; if it lies outside the installation, operations fail with a clear access error.
