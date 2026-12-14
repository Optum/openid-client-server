import test from 'ava'
import {createHash, generateKeyPairSync, sign} from 'node:crypto'
import {Writable} from 'node:stream'
import {MemorySessionStore, createRequestListener} from '../src'
import {cookies, listen} from './helpers/http'
import {issuer, origin, testOptions} from './helpers/test-options'

import {SqliteStore} from './helpers/sqlite-store'

const browser = globalThis.fetch
function signingKey(kid: string) {
    const pair = generateKeyPairSync('rsa', {modulusLength: 2048})
    return {
        jwk: {...pair.publicKey.export({format: 'jwk'}), kid, alg: 'RS256'},
        sign(payload: Record<string, unknown>) {
            const encode = (value: unknown) =>
                Buffer.from(JSON.stringify(value)).toString('base64url')
            const body = encode({alg: 'RS256', kid}) + '.' + encode(payload)
            return (
                body +
                '.' +
                sign('sha256', Buffer.from(body), pair.privateKey).toString(
                    'base64url'
                )
            )
        }
    }
}

for (const oauth of [false, true]) {
    test.serial(
        (oauth ? 'OAuth' : 'OIDC') +
            ' code flow binds the profile to each login and consumes the transaction once',
        async t => {
            const options = structuredClone(testOptions)
            options.clientServerOptions.enableOauth2 = oauth
            options.clientServerOptions.scope = oauth
                ? 'read:openid-profile'
                : 'openid profile'
            const logs: string[] = []
            options.loggerOptions.level = 'trace'
            options.loggerDestination = new Writable({
                write(chunk, _, done) {
                    logs.push(chunk.toString())
                    done()
                }
            })
            const keys = [signingKey('first'), signingKey('next')]
            let key = keys[0]
            let profile = 'alice'
            let authorization = new URL(issuer)
            let subject = profile
            let audience = 'fixture-client'
            let count = 0
            let onRefresh: (() => void) | undefined
            let refreshGate: Promise<void> | undefined
            const credentials: string[] = []
            globalThis.fetch = async (input, init) => {
                const path = new URL(String(input)).pathname
                if (path === '/.well-known/openid-configuration')
                    return Response.json({
                        issuer,
                        authorization_endpoint: issuer + '/authorize',
                        token_endpoint: issuer + '/token',
                        jwks_uri: issuer + '/keys',
                        userinfo_endpoint: issuer + '/profile',
                        id_token_signing_alg_values_supported: ['RS256']
                    })
                if (path === '/keys')
                    return Response.json({keys: keys.map(k => k.jwk)})
                if (path === '/profile')
                    return Response.json(oauth ? {id: profile} : {sub: profile})
                if (path !== '/token')
                    throw new Error('unexpected fixture endpoint')
                count++
                const fields = new URLSearchParams(String(init?.body))
                if (fields.get('grant_type') === 'refresh_token') {
                    t.is(fields.get('refresh_token'), 'refresh-fixture')
                    onRefresh?.()
                    await refreshGate
                    return Response.json({
                        access_token: 'opaque-refreshed',
                        expires_in: 300,
                        token_type: 'Bearer'
                    })
                }
                const verifier = fields.get('code_verifier')!
                t.is(
                    createHash('sha256').update(verifier).digest('base64url'),
                    authorization.searchParams.get('code_challenge')!
                )
                credentials.push(verifier)
                const now = Math.floor(Date.now() / 1000)
                const idToken = oauth
                    ? undefined
                    : key.sign({
                          iss: issuer,
                          aud: audience,
                          sub: subject,
                          iat: now,
                          exp: now + 300,
                          nonce: authorization.searchParams.get('nonce')
                      })
                if (idToken) credentials.push(idToken)
                return Response.json({
                    access_token: 'opaque-fixture-' + subject,
                    expires_in: 300,
                    refresh_token: 'refresh-fixture',
                    token_type: 'Bearer',
                    id_token: idToken
                })
            }
            t.teardown(() => {
                globalThis.fetch = browser
            })
            const store = oauth ? new SqliteStore() : new MemorySessionStore()
            if (store instanceof SqliteStore) t.teardown(() => store.close())
            const upstream = await listen((req, res) => {
                res.end(req.headers.authorization)
            })
            t.teardown(upstream.close)
            options.proxyOptions = {
                proxyPaths: ['/api', '/relying-party'],
                proxyHosts: [upstream.url, upstream.url],
                useIdToken: [false, true]
            }
            const app = await listen(
                await createRequestListener(options, store, async (_, res) => {
                    res.end('content')
                })
            )
            t.teardown(app.close)
            const request = (
                path: string,
                cookie = '',
                method = 'GET',
                headers: Record<string, string> = {}
            ) =>
                browser(app.url + path, {
                    redirect: 'manual',
                    method,
                    headers: {cookie, ...headers}
                })
            async function begin(cookie = '', returnTo = '/private') {
                const response = await request(
                    '/openid/signin?returnTo=' + encodeURIComponent(returnTo),
                    cookie
                )
                authorization = new URL(response.headers.get('location')!)
                t.is(
                    authorization.searchParams.get('code_challenge_method'),
                    'S256'
                )
                t.is(authorization.searchParams.has('nonce'), !oauth)
                credentials.push(authorization.searchParams.get('state')!)
                return {
                    pending: cookies(response),
                    query:
                        '?code=code-fixture&state=' +
                        authorization.searchParams.get('state')
                }
            }
            const complete = (pending: string, query: string) =>
                request('/openid/process-callback' + query, pending)
            t.false((await request('/about')).headers.has('set-cookie'))
            t.is((await request('/private')).status, 302)
            t.is((await request('/private.html')).status, 302)
            t.is((await request('/_next/data/build/private.json')).status, 302)
            t.is((await request('/private-other')).status, 200)
            t.is((await request('/openid/userinfo-extra')).status, 200)
            const a = await begin()
            const bridge = await request('/openid/callback' + a.query)
            t.false((await bridge.text()).includes('code-fixture'))
            const grants = await Promise.all([
                complete(a.pending, a.query),
                complete(a.pending, a.query)
            ])
            t.is(count, 1)
            const logged = grants.find(
                r => r.headers.get('location') === '/private'
            )!
            const cookieA = cookies(logged)
            t.truthy(cookieA)
            const idResponse = await request('/relying-party', cookieA)
            if (oauth) t.is(idResponse.status, 401)
            else
                t.regex(await idResponse.text(), /^Bearer [^.]+\.[^.]+\.[^.]+$/)
            t.is((await request('/openid/userinfo', a.pending)).status, 401)
            t.deepEqual(
                (
                    (await (
                        await request('/openid/userinfo', cookieA)
                    ).json()) as any
                )[oauth ? 'id' : 'sub'],
                'alice'
            )
            t.is((await request('/private', cookieA)).status, 200)
            key = keys[1]
            subject = profile = 'bob'
            const b = await begin(cookieA, 'https://elsewhere.example/')
            const result = await complete(b.pending, b.query)
            t.is(result.headers.get('location'), '/')
            const cookieB = cookies(result)
            t.not(cookieA, cookieB)
            t.is((await request('/openid/userinfo', cookieA)).status, 401)
            t.is(
                (
                    (await (
                        await request('/openid/userinfo', cookieB)
                    ).json()) as any
                )[oauth ? 'id' : 'sub'],
                'bob'
            )
            const id = cookieB.split(';')[0].slice(4)
            async function expire() {
                const current = (await store.get(id))!
                await store.replace(current, {
                    tokens: {...current.tokens!, expiresAt: Date.now() - 1000}
                })
            }
            await expire()
            t.is(
                await (
                    await request('/api/normal?label=query-fixture', cookieB)
                ).text(),
                'Bearer opaque-refreshed'
            )
            t.is((await request('/api/normal', cookieB, 'POST')).status, 403)
            t.is(
                (await request('/api/normal', cookieB, 'POST', {origin}))
                    .status,
                200
            )
            profile = 'different'
            t.is((await request('/openid/userinfo', cookieB)).status, 401)
            if (!oauth) {
                audience = 'other-client'
                const bad = await begin()
                t.regex(
                    (await complete(bad.pending, bad.query)).headers.get(
                        'location'
                    )!,
                    /^\/openid-error\?/
                )
                audience = 'fixture-client'
                key = signingKey('unavailable')
                const missing = await begin()
                t.regex(
                    (
                        await complete(missing.pending, missing.query)
                    ).headers.get('location')!,
                    /^\/openid-error\?/
                )
            }
            t.is((await request('/openid/signout', cookieB)).status, 405)
            t.is(
                (
                    await request('/openid/signout', cookieB, 'POST', {
                        origin: 'https://elsewhere.example'
                    })
                ).status,
                403
            )
            profile = subject
            await expire()
            const refreshStarted = new Promise<void>(resolve => {
                onRefresh = resolve
            })
            let release!: () => void
            refreshGate = new Promise<void>(resolve => {
                release = resolve
            })
            const pendingProfile = request('/openid/userinfo', cookieB)
            await refreshStarted
            t.is(
                (await request('/openid/signout', cookieB, 'POST', {origin}))
                    .status,
                302
            )
            release()
            t.is((await pendingProfile).status, 401)
            t.is(await store.get(id), undefined)
            t.is((await request('/openid/userinfo', cookieB)).status, 401)
            const log = logs.join('')
            t.truthy(log)
            for (const value of [
                ...credentials,
                'opaque-fixture',
                'refresh-fixture',
                'query-fixture',
                'opaque-refreshed',
                'code-fixture',
                cookieB.split(';')[0].slice(4)
            ])
                t.false(log.includes(value))
        }
    )
}
