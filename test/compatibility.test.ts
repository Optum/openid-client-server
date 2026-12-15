import {generateKeyPairSync} from 'node:crypto'
import {once} from 'node:events'
import {AddressInfo} from 'node:net'
import {sign} from 'jsonwebtoken'
import {Client, TokenSet} from 'openid-client'
import {stubInterface} from 'ts-sinon'
import nock from 'nock'
import test from 'ava'
import {clientServer, MemorySessionStore} from '../src'
import {refreshSession} from '../src/middleware/refresh'
import {pathFromReferer} from '../src/middleware/util'
import {
    discoveryPath,
    issuer,
    openIdDiscoveryConfiguration,
    testOptionsWithProxy
} from './helpers/test-options'

const cookieHeader = (response: Response) =>
    response.headers
        .getSetCookie()
        .map(cookie => cookie.split(';')[0])
        .join('; ')

test.serial(
    'code sign-in keeps profile claims, protected pages, configured proxy headers and GET sign-out',
    async t => {
        const {publicKey, privateKey} = generateKeyPairSync('rsa', {
            modulusLength: 2048
        })
        const opts = {
            ...testOptionsWithProxy,
            proxyOptions: {
                ...testOptionsWithProxy.proxyOptions,
                maxRequestBytes: 4
            },
            sessionOptions: {
                ...testOptionsWithProxy.sessionOptions,
                secure: true
            },
            clientMetadata: {
                ...testOptionsWithProxy.clientMetadata,
                client_secret: 'fixture',
                redirect_uris: ['https://app.test/openid/callback']
            },
            clientServerOptions: {
                ...testOptionsWithProxy.clientServerOptions,
                scope: 'openid profile',
                enablePKCE: true,
                securedPaths: ['/private']
            }
        }
        const provider = nock(issuer)
            .get(discoveryPath)
            .reply(200, openIdDiscoveryConfiguration)
        const store = new MemorySessionStore()
        const server = await clientServer({
            coreOptions: opts,
            sessionStore: store,
            contentHandler: async (_req, res) => {
                res.end('page')
            }
        })
        server.listen(0, '127.0.0.1')
        await once(server, 'listening')
        t.teardown(() => {
            server.closeAllConnections()
            server.close()
            nock.cleanAll()
        })
        const base =
            'http://127.0.0.1:' + (server.address() as AddressInfo).port
        let cookie = ''
        const get = (path: string) =>
            fetch(base + path, {
                redirect: 'manual',
                headers: {cookie, 'X-Tenant-ID': 'acme'}
            })
        const initial = await get('/priv%61te/Annual%20Report')
        t.is(initial.headers.get('location'), '/openid/signin')
        t.true(
            initial.headers
                .getSetCookie()
                .every(value => /; secure/i.test(value))
        )
        cookie = cookieHeader(initial)
        const login = await get('/openid/signin')
        const auth = new URL(login.headers.get('location')!)
        t.is(auth.searchParams.get('code_challenge_method'), 'S256')
        t.truthy(auth.searchParams.get('nonce'))
        const state = auth.searchParams.get('state')
        t.truthy(state)
        const id_token = sign(
            {
                sub: 'alice',
                roles: ['reader'],
                nonce: auth.searchParams.get('nonce') ?? undefined
            },
            privateKey,
            {
                issuer: openIdDiscoveryConfiguration.issuer,
                audience: opts.clientMetadata.client_id,
                expiresIn: 3600,
                algorithm: 'RS256',
                keyid: 'fixture'
            }
        )
        provider
            .post('/oauth/token', body => Boolean(body.code_verifier))
            .reply(200, {
                id_token,
                token_type: 'Bearer',
                access_token: 'fixture',
                expires_in: 3600
            })
            .get('/.well-known/jwks.json')
            .twice()
            .reply(200, {
                keys: [
                    {
                        ...publicKey.export({format: 'jwk'}),
                        kid: 'fixture',
                        alg: 'RS256',
                        use: 'sig'
                    }
                ]
            })
            .get('/userinfo')
            .reply(200, {sub: 'alice', name: 'Alice'})
        const params = '?code=example&state=' + state
        const page = await get('/openid/callback' + params)
        t.true((await page.text()).includes('/openid/process-callback'))
        const callback = await get('/openid/process-callback' + params)
        t.is(callback.headers.get('location'), '/priv%61te/Annual%20Report')
        const original = cookie
        cookie = cookieHeader(callback)
        t.not(cookie, original)
        t.is(await (await get('/private/Annual%20Report')).text(), 'page')
        const profile = await get('/openid/userinfo')
        t.is(profile.status, 200)
        t.like((await profile.json()) as object, {
            name: 'Alice',
            roles: ['reader']
        })
        t.is((await get('/openid/userinfo')).status, 200)
        t.true(provider.isDone())
        const upstream = nock('https://host.test', {
            reqheaders: {
                'authorization': 'Bearer fixture',
                'x-tenant-id': 'acme',
                cookie
            }
        })
            .get('/items')
            .reply(302, '', {Location: '/list'})
            .get('/list')
            .reply(200, 'list')
            .get('/external')
            .reply(302, '', {Location: 'https://different.test/list'})
        t.is(await (await get('/proxy/items')).text(), 'list')
        t.is((await get('/proxy/external')).status, 502)
        t.true(upstream.isDone())
        t.is(
            (
                await fetch(base + '/proxy/items', {
                    method: 'POST',
                    headers: {cookie},
                    body: '12345'
                })
            ).status,
            413
        )
        t.is((await get('/openid/signout?session_state=unrelated')).status, 302)
        t.is((await get('/openid/userinfo')).status, 200)
        t.is((await get('/openid/signout')).status, 302)
        t.is((await get('/openid/userinfo')).status, 401)
    }
)
test('concurrent requests share a refresh and preserve a reusable refresh token', async t => {
    const store = new MemorySessionStore()
    const previous = new TokenSet({refresh_token: 'original', expires_at: 1})
    await store.set('id', {tokenSet: previous, userInfo: {sub: 'old'}})
    const client = stubInterface<Client>()
    client.refresh.resolves(new TokenSet({access_token: 'fresh'}))
    const request = () => refreshSession(store, 'id', client, previous)
    const [a, b] = await Promise.all([request(), request()])
    t.true(client.refresh.calledOnce)
    t.is(a, b)
    t.is(a.refresh_token, 'original')
    t.falsy((await store.get('id'))?.userInfo)
})
test('a refresh finishing after logout leaves the session closed', async t => {
    const store = new MemorySessionStore()
    const previous = new TokenSet({refresh_token: 'original'})
    await store.set('id', {tokenSet: previous})
    const client = stubInterface<Client>()
    client.refresh.callsFake(async () => {
        await store.destroy('id')
        return new TokenSet({access_token: 'fresh'})
    })
    await t.throwsAsync(refreshSession(store, 'id', client, previous))
    t.is(await store.get('id'), undefined)
})
test('return paths stay local', t => {
    t.is(pathFromReferer('https://app.test//other.test/path'), '/')
    t.is(pathFromReferer('https://app.test/a%20b?q=x'), '/a%20b?q=x')
})
