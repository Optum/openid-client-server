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
    This module leverages the <a href="https://www.npmjs.com/package/openid-client">openid-client</a> module to implement a web server that secures any Web UI framework that can be hosted by <a href="https://nodejs.org/en/">Node.js</a> with Authorization Code Flow (optional <a href="https://tools.ietf.org/html/rfc7636">Proof Key</a>), Implicit Flow or Hybrid Flow. The module also provides configurable proxy endpoints that include the user token automatically in requests to API endpoints, as well a session management making it easier to create Web UI's that are "secure by default".
</p>

<p align="center">
    <a href="https://www.typescriptlang.org/">
        <img src="https://badgen.net/badge/icon/typescript?icon=typescript&label" title="Built with TypeScript" />
    </a>
    <a href="https://github.com/xojs/xo">
        <img src="https://img.shields.io/badge/code_style-XO-5ed9c7.svg" title="XO code style" />
    </a>
</p>

## Upgrading from 1.1.5 to 1.2.0

Use Node.js 22.12.0 or later. Existing GET sign-out links, the two-step callback, OAuth profiles, merged OpenID profile claims, proxy header options and the five session-store methods remain available.

This release uses [openid-client 5.7.1](https://github.com/panva/openid-client/tree/v5.7.1) to retain the class-based client and token set interfaces. [Upstream maintenance](https://github.com/panva/openid-client#supported-versions) is limited to 6.x. Test your provider configuration before deployment, especially if you use custom client metadata or persist token sets. Use authorization code flow with PKCE where supported.

### Deployment checklist

- Use HTTPS and independent, randomly generated session keys. Set `OPENID_SESSION_SECURE=true` when TLS terminates at a reverse proxy. Keep SameSite enabled for GET sign-out.
- Sign-in issues a fresh session ID. Custom stores must persist the nonce along with the other sign-in fields. The default store removes anonymous sessions older than 30 minutes during periodic checks on writes. Coordinate refresh and logout across processes if you run multiple instances.
- The UserInfo subject must match the ID token subject before merging claims. A sign-out request supplying `session_state` must match the current session.
- Match each proxy path to one HTTP or HTTPS URL. Omit optional flag lists or supply one value per path. Set `OPENID_PROXY_EXCLUDE_COOKIE=true` for each upstream that does not need browser cookies. The proxy follows redirects within the configured origin only.
- Proxy defaults are 32 MiB per request, 64 MiB per response and 30 seconds per upstream operation including redirects. Adjust `OPENID_PROXY_MAX_REQUEST_BYTES`, `OPENID_PROXY_MAX_RESPONSE_BYTES` and `OPENID_PROXY_TIMEOUT_MS` for larger transfers.
- Use paths with ordinary separators. Encoded spaces and query values work. Duplicate separators, encoded slashes, dot segments and malformed path encodings return HTTP 400.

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

The `resolveOptions` function will leverage environmental variables to auto-build all options with defaults. It can be required in the server setup module via `import {resolveOptions} from '@optum/openid-client-server'`.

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

## Background

The original goal of this module was to provide as easy way to implement OpenID flows with [Next.js](https://nextjs.org/) applications via a [custom Next.js](https://nextjs.org/docs/advanced-features/custom-server) server. There were issues leveraging frameworks like [Koa.js](https://koajs.com/) for "easy wins" in session management and out-of-the-box middleware, so tides turned to using Node's core [`http`](https://nodejs.org/api/http.html) module. The result ended up working for any Web UI that could be served by Node.js, so here we are.

## Development

### Environment

<p>
  <ul>
    <li>
        The server requires Node.js 22.12.0 or later. Development and release automation use Node.js 26 LTS.
    </li>
    <li>
        The repository uses Yarn 4.19.0.
        <pre>$ npx --yes @yarnpkg/cli-dist@4.19.0 install --immutable</pre>
    </li>
  </ul>
</p>

Run `npm run type-check`, `npm test` and `npm run build`. See the [release instructions](.github/CONTRIBUTING.md#publishing-a-release) for staged npm approval.

### Editors

**VS Code**

-   [Prettier - Code Formatter](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

**IntelliJ**

-   [Prettier](https://www.jetbrains.com/help/idea/prettier.html)
