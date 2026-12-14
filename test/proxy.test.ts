import test from 'ava'
import {request} from 'node:http'
import {once} from 'node:events'
import {executeRequest, proxyRoutes} from '../src/middleware/proxy-middleware'
import {listen} from './helpers/http'

test('proxy configuration validates each optional array independently and prefers specific routes', t => {
    const base = {
        proxyPaths: ['/api', '/api/files'],
        proxyHosts: ['https://api.example', 'https://files.example']
    }
    for (const key of ['excludeCookie', 'useIdToken', 'excludeOriginHeaders']) {
        t.throws(() => proxyRoutes({...base, [key]: [true]}))
        t.throws(() => proxyRoutes({...base, [key]: []}))
    }
    t.throws(() => proxyRoutes({...base, proxyHosts: []}))
    t.throws(() =>
        proxyRoutes({
            ...base,
            proxyHosts: ['file:///api', 'https://files.example']
        })
    )
    for (const cookie of [true, false])
        for (const headers of [true, false])
            for (const idToken of [true, false]) {
                const route = proxyRoutes({
                    ...base,
                    excludeCookie: [false, cookie],
                    excludeOriginHeaders: [false, headers],
                    useIdToken: [false, idToken]
                })[0]
                t.is(route.path, '/api/files')
                t.is(route.omitHeaders, headers)
                t.is(route.useIdToken, idToken)
            }
})

test('proxy streams binary data within limits, filters headers and stops at redirect responses', async t => {
    let requests = 0
    let upstreamHeaders
    const upstream = await listen(async (req, res) => {
        requests++
        upstreamHeaders = req.headers
        if (req.url === '/base/same' || req.url === '/base/other') {
            res.writeHead(302, {
                location:
                    req.url === '/base/same'
                        ? '/new'
                        : 'https://elsewhere.example/new'
            })
            res.end()
            return
        }
        if (req.url === '/base/large') {
            res.writeHead(200, {'content-length': 17})
            res.end(Buffer.alloc(17))
            return
        }
        if (req.url === '/base/chunks') {
            res.write(Buffer.alloc(16))
            res.end(Buffer.alloc(1))
            return
        }
        t.is(req.url, '/base/files?name=a%2Fb&name=c')
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        res.writeHead(201, {
            'set-cookie': 'upstream=fixture',
            'x-upstream': 'private',
            'content-type': 'application/octet-stream'
        })
        res.end(Buffer.concat(chunks))
    })
    t.teardown(upstream.close)
    const route = proxyRoutes({
        proxyPaths: ['/api'],
        proxyHosts: [upstream.url + '/base/']
    })[0]
    const app = await listen((req, res) =>
        executeRequest(
            req,
            res,
            route,
            new URL(req.url!, 'http://app.example'),
            'fixture',
            {requestBytes: 16, responseBytes: 16, timeoutMs: 3000}
        )
    )
    t.teardown(app.close)
    const bytes = Buffer.from([
        0, 255, 128, 1, 2, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
    ])
    const response = await fetch(app.url + '/API/files?name=a%2Fb&name=c', {
        method: 'POST',
        headers: {
            'cookie': 'sid=fixture',
            'authorization': 'incoming',
            'x-forwarded-for': 'fixture',
            'content-type': 'application/octet-stream'
        },
        body: bytes
    })
    t.is(response.status, 201)
    t.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
    t.like(upstreamHeaders!, {
        'authorization': 'Bearer fixture',
        'content-type': 'application/octet-stream'
    })
    t.false('cookie' in upstreamHeaders!)
    t.false('x-forwarded-for' in upstreamHeaders!)
    t.false(response.headers.has('set-cookie'))
    t.false(response.headers.has('x-upstream'))
    for (const path of ['same', 'other', 'large'])
        t.is((await fetch(app.url + '/api/' + path)).status, 502)
    t.is(requests, 4)
    t.is(
        (
            await fetch(app.url + '/api/files', {
                method: 'POST',
                body: Buffer.alloc(17)
            })
        ).status,
        413
    )
    t.is(requests, 4)
    const upload = request(app.url + '/api/files', {method: 'POST'})
    const uploaded = once(upload, 'response')
    upload.write(Buffer.alloc(16))
    upload.end(Buffer.alloc(1))
    const [rejected] = await uploaded
    rejected.resume()
    t.is(rejected.statusCode, 413)
    await t.throwsAsync(async () =>
        (await fetch(app.url + '/api/chunks')).arrayBuffer()
    )
})

test('deadline and downstream disconnect cancel outstanding upstream requests', async t => {
    for (const disconnect of [false, true]) {
        let started!: () => void
        let stopped!: () => void
        const sent = new Promise<void>(resolve => {
            started = resolve
        })
        const closed = new Promise<void>(resolve => {
            stopped = resolve
        })
        const upstream = await listen((_, res) => {
            started()
            res.on('close', stopped)
        })
        t.teardown(upstream.close)
        const route = proxyRoutes({
            proxyPaths: ['/api'],
            proxyHosts: [upstream.url]
        })[0]
        const app = await listen((req, res) =>
            executeRequest(
                req,
                res,
                route,
                new URL(req.url!, 'http://app.example'),
                'fixture',
                {
                    requestBytes: 8,
                    responseBytes: 8,
                    timeoutMs: disconnect ? 5000 : 100
                }
            )
        )
        t.teardown(app.close)
        const client = request(app.url + '/api')
        client.on('error', () => {})
        const result = disconnect ? undefined : once(client, 'response')
        client.end()
        await sent
        if (disconnect) client.destroy()
        else t.is((await result!)[0].statusCode, 504)
        await closed
        t.pass()
    }
})
