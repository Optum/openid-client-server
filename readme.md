<p>
    <h2 align="center">openid-client-server</h2>
</p>

<p align="center">
    An OpenId Relying Party (RP, Client) application server.
</p>

<p align="center">
    <a href="https://openid.net/">
        <img src=".github/assets/oidc-client-server.svg" title="openid" width="100%" />
    </a>
</p>

<p align="center">
    A Node.js application server for OAuth and OpenID Connect authorization code flow. It manages browser sessions and forwards authenticated requests to configured API endpoints.
</p>

<p align="center">
    <a href="https://www.typescriptlang.org/">
        <img src="https://badgen.net/badge/icon/typescript?icon=typescript&label" title="Built with TypeScript" />
    </a>
    <a href="https://github.com/xojs/xo">
        <img src="https://img.shields.io/badge/code_style-XO-5ed9c7.svg" title="XO code style" />
    </a>
</p>

## Install

with npm

```console
$ npm install @optum/openid-client-server
```

with yarn

```console
$ yarn add @optum/openid-client-server
```

## Usage

### Options

The `resolveOptions` function will leverage environmental variables to auto-build all options with defaults. It can be required in the server setup module via `import {resolveOptions} from '@optum/openid-client-server`.

> For more info see the [.env.example](.env.example) file

### clientServer

Use the `clientServer` function to create a `http` server with an integrated [openid-client](https://www.npmjs.com/package/openid-client) and all features in [@optum/openid-client-server](https://www.npmjs.com/package/@optum/openid-client-server).

> With a Promise

```ts
import {IncomingMessage, ServerResponse} from 'http'
import {clientServer} from '@optum/openid-client-server'

import handle from 'serve-handler'

const port = parseInt(process.env.NEXT_SERVER_PORT ?? '8080', 10)

const serveHandler = async (
    req: IncomingMessage,
    res: ServerResponse
): Promise<void> => {
    await handle(req, res, {
        public: 'public',
        directoryListing: false,
        headers: [
            {
                source: '**/*.*',
                headers: [
                    {
                        key: 'Cache-Control',
                        value: 'max-age=0'
                    }
                ]
            }
        ]
    })
}

clientServer({
    contentHandler: serveHandler
})
    .then(server =>
        server.listen(port, () => {
            console.log(`> Ready on http://localhost:${port}`)
        })
    )
    .catch(() => {
        console.log('Static content server failed to start')
    })
```

> With a Async Await

```ts
import {IncomingMessage, ServerResponse} from 'http'
import {clientServer} from '@optum/openid-client-server'

import handle from 'serve-handler'

const port = parseInt(process.env.NEXT_SERVER_PORT ?? '8080', 10)

;(async (): Promise<void> => {
    try {
        const serveHandler = async (
            req: IncomingMessage,
            res: ServerResponse
        ): Promise<void> => {
            await handle(req, res, {
                public: 'public',
                directoryListing: false,
                headers: [
                    {
                        source: '**/*.*',
                        headers: [
                            {
                                key: 'Cache-Control',
                                value: 'max-age=0'
                            }
                        ]
                    }
                ]
            })
        }

        const server = await clientServer({contentHandler: serveHandler})

        server.listen(port, () => {
            console.log(`> Ready on http://localhost:${port}`)
        })
    } catch {
        console.log('Static content server failed to start')
    }
})()
```

> For a [Next.js](https://nextjs.org/) example, see: [examples/nextjs](./examples/nextjs) file

## Upgrading from 1.x

Register the first `OPENID_REDIRECT_URIS` value with the provider and set its path to `OPENID_CALLBACK_PATH`. Its origin is the public application origin. Use HTTPS in production, including when TLS terminates at a reverse proxy. HTTPS callback configuration marks the session cookies Secure. Generate random session signing keys and keep them outside the public directory.

Login uses authorization code flow and S256 PKCE by default. Use an explicit `openid` scope for OIDC. OAuth-only profiles come from the configured HTTPS profile endpoint and must contain a stable `sub` or `id`. Opaque access tokens are supported. Providers using implicit or hybrid flow need a code-flow client registration. The server supports public clients and client secret authentication using Basic or POST.

Submit logout using a same-origin HTML form with `method="post"`. The logout endpoint operates on the signed browser session only. Provider-initiated logout is unsupported. Browser requests that modify a proxied resource also require a matching Origin header.

Configure protected pages by complete path segment. Built-in endpoints match the whole path. The server accepts unescaped ASCII path segments and rejects ambiguous paths before handing them to the application. Query values can use percent encoding. HTML and Next.js page-data aliases share the page's access check. Register any additional aliases introduced by application rewrites in `OPENID_SECURED_PATHS`.

Each proxy path needs one upstream. Configure upstreams that accept the same access-token audience and scopes as the registered client. Any supplied per-route option needs one boolean per path. Proxy requests forward Accept, Accept-Language and Content-Type plus the selected bearer token. The default uses the access token. Enable `OPENID_PROXY_USE_ID_TOKEN` only for an upstream acting as the same relying party. `OPENID_PROXY_EXCLUDE_ORIGIN_HEADERS` suppresses the three browser headers. Cookies are always excluded in both directions. The proxy returns 502 for upstream redirects. Each exchange allows 8 MiB of request data, 32 MiB of response data and 30 seconds. A response interrupted after headers are sent ends with a closed stream.

Existing sessions must sign in again. The default in-process store allows 10,000 sessions, 30 minutes idle time and eight hours absolute lifetime. Login transactions expire after five minutes. For multi-instance deployments, implement the exported `SessionStore` against shared storage. Return isolated snapshots. Generate a fresh random ID on creation and rotation, and a new revision on every replacement. Compare the previous revision and expiry, replace the entire record and invalidate the old ID on rotation in one atomic operation. Return `undefined` when the record expired, changed or was deleted. Enforce idle and absolute deadlines and a storage capacity. Drain old application instances or use a fresh store namespace when upgrading.

## Background

The original goal of this module was to provide as easy way to implement OpenID flows with [Next.js](https://nextjs.org/) applications via a [custom Next.js](https://nextjs.org/docs/advanced-features/custom-server) server. There were issues leveraging frameworks like [Koa.js](https://koajs.com/) for "easy wins" in session management and out-of-the-box middleware, so tides turned to using Node's core [`http`](https://nodejs.org/api/http.html) module. The result ended up working for any Web UI that could be served by Node.js, so here we are.

## Development

### Environment

<p>
  <ul>
    <li>
        The server requires Node.js 22.12 or later. Development and release automation use Node.js 26 LTS.
    </li>
    <li>
        The repository uses Yarn 4.19.0.
        <pre>$ npx --yes @yarnpkg/cli-dist@4.19.0 install --immutable</pre>
    </li>
  </ul>
</p>

### Editors

**VS Code**

-   [Prettier - Code Formatter](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

**IntelliJ**

-   [Prettier](https://www.jetbrains.com/help/idea/prettier.html)
