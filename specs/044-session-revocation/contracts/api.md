# Session API

`DELETE /sessions` authenticates the bearer token and ends that token, returning
204. Later authenticated requests with it return 401. Other tokens remain
valid. Both authenticated artifact streams close when their token expires or
is revoked, subject to the accepted check-to-enqueue window. A client checks
session validity after stream closure instead of assuming every closure means
sign-out. The web client clears the local session after 204 or 401; for network
and server failures it retains the session and reports the failure.
