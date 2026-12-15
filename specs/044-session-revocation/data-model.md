# Data model: Session revocation

An existing session has a hashed token, username and expiration. Sign-out ends
the presented token only; password replacement ends every current token for
the username. Expiration at or before the clock time is invalid. A stream holds
the token from its original request and closes on invalidity.
