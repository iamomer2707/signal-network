# Optional LinkedIn access

The dashboard works with your own LinkedIn export without a developer app. The export normally includes more information than the direct connections endpoint. No mode sends invitations, reads messages from LinkedIn, or publishes posts.

## Choose one mode

| `LINKEDIN_MODE` | Approved access required | Dashboard behavior |
| --- | --- | --- |
| `profile` | [Sign In with LinkedIn using OpenID Connect](https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/sign-in-with-linkedin-v2) with `openid profile` | Shows the consenting member’s name. Import the network separately from a local file. |
| `connections` (default) | [Restricted Connections API](https://learn.microsoft.com/en-us/linkedin/shared/integrations/people/connections-api) with `r_1st_connections` | On request, imports visible first-degree names and reports LinkedIn’s total. This mode does not request the member’s own profile. |

LinkedIn must grant the chosen permission to the developer app. Ordinary sign-in does not grant connections access. Respect the data handling terms of your LinkedIn agreement.

Profile mode uses the access token once at LinkedIn’s UserInfo endpoint and keeps just the display name for that session. It does not request email, process the ID token, verify identity or use the name to authorize access. There are no server-side user accounts. The app never links a profile to saved records by name.

## Run locally

Use Node.js 22 or later on macOS or Linux. No packages are needed. With no environment variables set, run `node server.js` and open [the local dashboard](http://127.0.0.1:8787/). OAuth stays disabled on plain HTTP.

For local OAuth, supply an already trusted TLS certificate valid for the IP address `127.0.0.1` and its matching private key. Keep both PEM files outside the repository. Register the exact callback `https://127.0.0.1:8787/auth/linkedin/callback` on the developer app’s Auth tab. Set the variables below, start the server, and open [the HTTPS dashboard](https://127.0.0.1:8787/). If your app cannot register a loopback redirect, use the file importer or an approved deployment. Never bypass certificate warnings.

## Server configuration

Supply credentials through a server-side secret manager. Keep them out of static files, command history, logs, URLs and source control. Follow LinkedIn’s [authorization code flow](https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow).

| Variable | Value |
| --- | --- |
| `LINKEDIN_CLIENT_ID` | Approved app’s client ID |
| `LINKEDIN_CLIENT_SECRET` | Approved app’s secret |
| `LINKEDIN_MODE` | Choose one of the two modes above. |
| `LINKEDIN_TLS_CERT` | Local HTTPS only. Absolute path to the trusted PEM certificate. |
| `LINKEDIN_TLS_KEY` | Local HTTPS only. Absolute path to its private key. |
| `PORT` | Loopback port, default `8787`. Update any local callback and proxy configuration if changed. |
| `PUBLIC_ORIGIN` | Public proxy only. One exact HTTPS origin such as `https://signal.example` without a trailing slash, path, credentials, query or fragment. |

## Deploy behind a trusted HTTPS proxy

Use a dedicated hostname and a single Node process on the same trusted machine as the reverse proxy. Static hosting alone cannot process OAuth callbacks. The server always listens on `127.0.0.1`. Do not publish the Node port or share the hostname with untrusted applications.

1. Configure the proxy with a valid HTTPS certificate. Reject unknown hosts, redirect HTTP to HTTPS, and pass only the selected HTTPS host to the loopback process. Set `PUBLIC_ORIGIN` to that exact origin. Leave `LINKEDIN_TLS_CERT` and `LINKEDIN_TLS_KEY` unset so the proxy handles TLS.
2. Pass the exact external host as `Host`. Overwrite any incoming `X-Forwarded-Proto` header with `https` in the TLS virtual host. Preserve the browser’s `Origin` and fetch metadata. Keep caching and request logging disabled for this app, including at any upstream edge. Authorization codes appear in callback query strings. Never record cookies, tokens or response bodies.
3. Rate-limit authorization and API requests at the proxy. The app caps pending and active sessions at 100. Use a single process because sessions are in memory. Configure proxy timeouts for paginated imports.
4. Register the public callback, for example `https://signal.example/auth/linkedin/callback`, in the LinkedIn developer portal. Review the disclosure at `/privacy.html` before providing its public URL. Start the server with the chosen mode and credentials. Check `/api/status` through the public HTTPS URL.

Example Nginx location inside the selected HTTPS virtual host, assuming the default port and a dedicated host. Replace `signal.example` with the exact configured hostname. Configure TLS, unknown-host rejection, log redaction and rate limits for your deployment separately.

```nginx
location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host signal.example;
    proxy_set_header X-Forwarded-Proto https;
    proxy_cache off;
    access_log off;
}
```

## Sessions and privacy

Connect from the dashboard and sign in only on LinkedIn. The server validates a browser-bound, single-use state and rotates the session cookie on success. Cookies are host-only, Secure, HttpOnly and SameSite=Lax. Pending consent lasts ten minutes. A linked session lasts at most one hour and ends earlier on token expiry, disconnect or server shutdown. In connections mode the access token stays in server memory. Contacts download only after an explicit request.

Disconnect clears that browser’s server session. It does not revoke the developer app’s permission on LinkedIn or erase data saved in the browser. Browser data belongs to the browser profile and origin, independent of the LinkedIn session. Use separate browser profiles on shared devices. HTTP, HTTPS and different ports have separate browser storage.

## Endpoints

| Action | Request | Result |
| --- | --- | --- |
| Check configuration | `GET /api/status` | `{configured, connected, profileName, canReadConnections}`. The name is empty outside a linked profile session. The last flag reflects the configured mode. LinkedIn can still deny access. |
| Start consent | Navigate to `/auth/linkedin` | The callback redirects to `/?linked=1` on success and `/?linked=0` on failure. |
| Request names | `GET /api/connections` | `{rows, total}` in connections mode. Profile-only deployments return HTTP 403. |
| End session | `POST /api/disconnect` | A same-origin request clears the cookie and returns updated status. |

The server requests the documented `(elements(*(to~)),paging)` projection, up to 50 records per page and at most 600 pages. A failed page returns an error instead of partial data. Privacy settings can hide names, so the total may exceed visible rows. The import leaves company, title, date and public profile URL blank. For access errors, verify the app’s approved scopes. For rate limits, try again later or use a local export.

Run `node --test server.test.js` for simulated provider and proxy tests. Tests require no credentials or network.
