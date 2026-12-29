# Browser sessions and protected requests

[Frontend overview](../README.md) · [Session owner](../src/session/owner.ts) · [API transport](../src/api/transport.ts)

The React app and API share an origin. Cognito handles sign-in. The session
Lambda handles the OAuth exchange and also serves as the API Gateway request
authorizer. The browser carries an opaque session identifier.

```mermaid
sequenceDiagram
    participant B as Browser
    participant G as API Gateway
    participant S as Session Lambda
    participant C as Cognito
    participant D as DynamoDB
    participant H as API handler
    B->>G: Start sign-in
    G->>S: POST /auth/login
    S->>D: Store short-lived flow
    S-->>G: Authorization URL and flow cookie
    G-->>B: Return sign-in instructions
    B->>C: Sign in
    C-->>B: Redirect with code and state
    B->>G: GET /auth/callback
    G->>S: Forward callback
    S->>D: Check and claim flow
    S->>C: Exchange code with PKCE verifier
    C-->>S: OAuth tokens
    S->>D: Store validated session
    S-->>G: Issue session cookie
    G-->>B: Set HttpOnly cookie
    B->>G: Protected request with cookie
    G->>S: Authorize request
    S->>D: Read current session
    alt Authorized
        S-->>G: Owner context
        G->>H: Invoke with verified context
        H-->>G: Result
        G-->>B: Response
    else Denied
        S-->>G: Deny
        G-->>B: Reject request
    end
```

## Session boundaries

- The callback checks state and browser binding before exchanging the code.
  OAuth tokens stay on the server. A Secure, HttpOnly cookie identifies the
  session. The database key is a hash of the identifier.
- On each protected request, the authorizer checks the session status, stored
  owner flag and expiry. The session Lambda verifies Cognito group membership
  at sign-in and token refresh. API Gateway does not cache authorization results.
  DynamoDB TTL cleans up old records independently of the access decision.
- Protected writes require an exact origin match and a session-bound CSRF
  token. The session bootstrap provides the client with the CSRF token.

## Expiry and interrupted requests

The session has a two-hour absolute lifetime. Refresh can renew access within
that window. An uncertain refresh requires a new sign-in. Logout revokes the
session, but an already admitted request may finish.

The frontend can recover a read after refresh. A decision whose response was
lost stays unconfirmed until the owner resolves it or retries the original
request. This avoids silently repeating a write on navigation.

See the backend [session handler](https://github.com/AlexS968/job-agent/blob/main/infra/page/session/session_handler.py)
and [session store](https://github.com/AlexS968/job-agent/blob/main/infra/page/session/session_store.py)
for the server-side checks.
