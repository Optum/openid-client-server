# @optum/openid-client-server

A Node.js HTTP server for OpenID Connect (OIDC) and OAuth 2.0 authorization code flow. It manages browser sessions, protects application routes, and forwards authenticated requests to configured APIs.

**Version 2 requires Node.js 22.12 or later.** Existing applications should start with [Upgrading from 1.x](#upgrading-from-1x).

## Quick start

Install the package in your application.

```sh
npm install @optum/openid-client-server@2
```

Register `http://localhost:8080/openid/callback` as a redirect URI for a web application at your identity provider. Create a local `.env` file with your provider's values. Generate a signing key with `openssl rand -hex 32`. Keep the file outside the public directory and out of version control.

```dotenv
OPENID_CLIENT_ID=your-client-id
OPENID_CLIENT_SECRET=your-client-secret
OPENID_SESSION_KEYS=replace-with-generated-key
OPENID_REDIRECT_URIS=http://localhost:8080/openid/callback
OPENID_DISCOVERY_ENDPOINT=https://issuer.example.com
OPENID_SCOPE=openid profile email
OPENID_SECURED_PATHS=/account
```

Save this example as `server.mjs`.

```js
import {clientServer} from '@optum/openid-client-server'

const server = await clientServer({
    async contentHandler(req, res, url) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        switch (url.pathname) {
            case '/':
                return res.end('<a href="/account">My account</a>')
            case '/account':
                return res.end(`
                    <a href="/openid/userinfo">View profile</a>
                    <form method="post" action="/openid/signout">
                        <button type="submit">Sign out</button>
                    </form>
                `)
            case '/openid-error':
                res.statusCode = 401
                return res.end('Sign-in failed. <a href="/">Try again</a>')
            default:
                res.statusCode = 404
                res.end('Page not found')
        }
    }
})

server.listen(8080)
```

Run `node --env-file=.env server.mjs` and open [the local application](http://localhost:8080). Select **My account** to sign in. After the provider returns you to the application, select **View profile** to see the profile JSON. Use **Sign out** to end the local session.

The server reads the process environment by default. To customize it, call `resolveOptions()`, edit the returned options and pass them as `coreOptions` to `clientServer()`. Supply `waitOn` to wait for framework initialization and `sessionStore` to use shared storage. The application owns the content handler and the error page.

See the [environment template](.env.example), [Microsoft Entra ID configuration](.github/azure.env.md) and [GitHub OAuth configuration](.github/github.env.md). Runnable examples cover [static HTML](examples/static/readme.md), [GitHub OAuth](examples/static-gh/readme.md) and [Next.js](examples/nextjs/readme.md).

## Upgrading from 1.x

Version 2 changes the runtime, authentication flow, HTTP behavior and exported session-store interface. Plan for users to sign in again when you deploy.

### Runtime and identity provider

- Upgrade application hosts, containers and CI to Node.js 22.12 or later. The package uses `openid-client` 6 and still supports CommonJS consumers.
- Register an authorization code client. Migrate implicit and hybrid registrations to `code`. S256 PKCE is enabled by default. Client authentication supports `client_secret_basic` (default with a secret), `client_secret_post` and `none` (default for public clients). Review any encrypted response, signed or encrypted request object, or certificate-bound token settings before upgrading.
- Set the first `OPENID_REDIRECT_URIS` entry to the public callback URL. Its path must match `OPENID_CALLBACK_PATH` exactly. Omit credentials, query and fragment. The origin determines allowed browser origins and return destinations. Use HTTPS in production, including behind a TLS terminator. An HTTPS callback marks the session cookie Secure.
- For OIDC, configure the HTTPS issuer or its standard discovery URL. Include the exact scope `openid` when specifying scopes. The default scope with discovery is `openid`. The provider must advertise a JWKS URI. The profile endpoint returns the provider's subject-checked UserInfo response when available, otherwise validated ID token claims. Check which fields your UI consumes.
- For OAuth-only providers with explicit endpoints, set `ENABLE_OAUTH2=true`, supply all three HTTPS endpoints and omit `openid` from the scope. The profile must contain a stable `sub` or `id`. The server accepts opaque bearer access tokens and fetches the profile from the provider.

### Browser routes

| Default route | Method | Behavior |
| --- | --- | --- |
| `/openid/signin` | GET | Starts login. An optional `returnTo` selects a same-origin destination. |
| `/openid/callback` | GET | Registered provider callback. The browser runs JavaScript to continue on the application origin. |
| `/openid/process-callback` | GET | Consumes the login transaction and rotates the session ID on success. |
| `/openid/userinfo` | GET | Returns profile JSON or 401. |
| `/openid/signout` | POST | Ends the signed browser session and redirects to `OPENID_SIGNED_OUT_PAGE`, defaulting to `/`. |

Replace logout links with the POST form in the quick start. Logout requires an `Origin` header matching the public callback origin. Provider-initiated logout via `session_state` is unsupported. The application must serve the error page, which defaults to `/openid-error`.

Route matching ignores case and a trailing slash. Built-in routes match the whole path. Protected and proxy routes match complete segments, so `/api` covers `/api/orders` and excludes `/api-v2`. The server rejects percent-encoded paths, repeated slashes and segments ending in a dot. Query values may be percent encoded. HTML and Next.js page-data aliases share the page's access check. Include additional application rewrites in `OPENID_SECURED_PATHS`.

### Proxy configuration

```dotenv
OPENID_PROXY_PATHS=/api,/reports
OPENID_PROXY_HOSTS=https://api.example.com/v1,https://reports.example.com
OPENID_PROXY_EXCLUDE_ORIGIN_HEADERS=false,true
```

The longest matching route wins. With these settings, `/api/orders?limit=10` maps to `https://api.example.com/v1/orders?limit=10`. Supply one host and one value for each enabled option per route, in the same order. Separate values with commas and omit spaces.

- Choose upstreams that accept the access token's audience and scopes. The default is the access token. Use `OPENID_PROXY_USE_ID_TOKEN=true` only for an upstream acting as the same relying party. A missing selected token returns 401.
- The proxy forwards only `Accept`, `Accept-Language` and `Content-Type` from the browser. `OPENID_PROXY_EXCLUDE_ORIGIN_HEADERS=true` suppresses all three. Cookies are always excluded in both directions, including when the legacy `OPENID_PROXY_EXCLUDE_COOKIE` flag is false.
- POST, PUT, PATCH and DELETE require a matching `Origin`. GET, HEAD and OPTIONS accept requests without bodies.
- Upstream redirects return 502. The proxy streams up to 8 MiB per request and 32 MiB per response, with a 30-second deadline. If a limit is reached after headers have been sent, the stream closes.

### Session stores and rollout

The default `MemorySessionStore` holds up to 10,000 sessions per process. Sessions expire after 30 minutes of inactivity or eight hours total. Login transactions expire after five minutes. Restarting the process clears in-memory sessions.

For multiple instances, use shared storage and the same signing keys on each instance. Drain 1.x instances or use a fresh store namespace before switching traffic. Replace the old `set` and `getByPair` methods with the following [SessionStore contract](src/session.ts).

| Method | Required behavior |
| --- | --- |
| `create(data)` | Store a complete record with a random ID, creation time and fresh revision. Return a snapshot. |
| `get(id)` | Return an isolated snapshot of a live record or `undefined`. Enforce idle and absolute expiry. |
| `replace(previous, data, rotate?)` | Atomically check expiry and revision, replace all data and issue a new revision. On rotation, issue a fresh ID and creation time and invalidate the old ID in the same operation. Return the new snapshot or `undefined` if the record changed, expired or disappeared. |
| `destroy(id)` and `clear()` | Delete one session or all sessions respectively. A delayed replacement must never recreate a deleted record. |

Before rollout, exercise login, profile retrieval, refresh, account switching, proxy requests and logout against your provider. Verify that the old cookie loses access after a successful account switch.

## Development

Use Node.js 26 and Yarn 4.19.0 for repository development. Run these commands from the repository root.

```sh
npx --yes @yarnpkg/cli-dist@4.19.0 install --immutable
npm run type-check
npm test
npm run build
npm pack --dry-run
```

See [Contributing](.github/CONTRIBUTING.md) for dependency updates and the staged release process.
