import * as http from 'node:http'
import * as https from 'node:https'
import {Transform} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {canonicalPath} from '../routes'
import type {ProxyOptions} from '../options'

export function proxyRoutes(options: ProxyOptions) {
    const {
        proxyPaths,
        proxyHosts,
        excludeCookie,
        excludeOriginHeaders,
        useIdToken
    } = options
    if (
        proxyPaths.length !== proxyHosts.length ||
        [excludeCookie, excludeOriginHeaders, useIdToken].some(
            flags =>
                flags !== undefined &&
                (flags.length !== proxyPaths.length ||
                    flags.some(value => typeof value !== 'boolean'))
        )
    ) {
        throw new Error('proxy settings must have one entry per route')
    }
    const routes = proxyPaths.map((path, i) => {
        const url = new URL(proxyHosts[i])
        if (
            !['http:', 'https:'].includes(url.protocol) ||
            url.username ||
            url.password ||
            url.hash
        )
            throw new Error('invalid proxy upstream')
        return {
            path: canonicalPath(path),
            url,
            omitHeaders: excludeOriginHeaders?.[i] ?? false,
            useIdToken: useIdToken?.[i] ?? false
        }
    })
    if (new Set(routes.map(route => route.path)).size !== routes.length)
        throw new Error('duplicate proxy route')
    return routes.sort((a, b) => b.path.length - a.path.length)
}

function limitBytes(limit: number) {
    let total = 0
    return new Transform({
        transform(chunk: Buffer, _, next) {
            total += chunk.length
            if (total > limit) next(new Error('body limit exceeded'))
            else next(null, chunk)
        }
    })
}

function selectHeaders(
    source: http.IncomingHttpHeaders,
    names: string[]
): http.OutgoingHttpHeaders {
    const headers: http.OutgoingHttpHeaders = {}
    const hop =
        source.connection
            ?.toLowerCase()
            .split(',')
            .map(name => name.trim()) ?? []
    for (const name of names) {
        const value = source[name]
        if (typeof value === 'string' && !hop.includes(name))
            headers[name] = value
    }
    return headers
}

export const proxyLimits = {
    requestBytes: 8 * 1024 * 1024,
    responseBytes: 32 * 1024 * 1024,
    timeoutMs: 30000
}

export async function executeRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    route: ReturnType<typeof proxyRoutes>[number],
    incoming: URL,
    token: string,
    limits = proxyLimits
): Promise<void> {
    const url = new URL(route.url)
    const suffix = incoming.pathname.slice(
        route.path === '/' ? 0 : route.path.length
    )
    if (suffix) url.pathname = url.pathname.replace(/\/$/, '') + suffix
    if (incoming.search) url.search = incoming.search
    const headers = selectHeaders(
        req.headers,
        route.omitHeaders ? [] : ['accept', 'content-type', 'accept-language']
    )
    headers.authorization = 'Bearer ' + token
    headers['accept-encoding'] = 'identity'
    const fail = (status: number) => {
        if (res.destroyed || res.writableEnded) return
        if (res.headersSent) res.destroy()
        else {
            res.writeHead(status, {connection: 'close'})
            res.end()
        }
    }
    if (Number(req.headers['content-length']) > limits.requestBytes) {
        fail(413)
        return
    }
    const bodyless =
        req.method === 'GET' ||
        req.method === 'HEAD' ||
        req.method === 'OPTIONS'
    if (
        bodyless &&
        (req.headers['transfer-encoding'] ||
            Number(req.headers['content-length']) > 0)
    ) {
        fail(400)
        return
    }
    const abort = new AbortController()
    const stop = () => abort.abort()
    let failure = 502
    const timer = setTimeout(() => {
        failure = 504
        stop()
    }, limits.timeoutMs).unref()
    req.once('aborted', stop)
    req.once('error', stop)
    res.once('close', stop)
    const upload = limitBytes(limits.requestBytes)
    upload.once('error', () => {
        failure = 413
        stop()
    })
    try {
        const upstream = await new Promise<http.IncomingMessage>(
            (resolve, reject) => {
                const transport = url.protocol === 'https:' ? https : http
                const outgoing = transport.request(
                    url,
                    {method: req.method, headers, signal: abort.signal},
                    resolve
                )
                outgoing.on('error', reject)
                outgoing.once('upgrade', (_, socket) => {
                    socket.destroy()
                    reject(new Error('unsupported upstream protocol'))
                })
                if (bodyless) outgoing.end()
                else req.pipe(upload).pipe(outgoing)
            }
        )
        if (
            (upstream.statusCode! >= 300 && upstream.statusCode! < 400) ||
            (upstream.headers['content-encoding'] &&
                upstream.headers['content-encoding'] !== 'identity') ||
            (req.method !== 'HEAD' &&
                Number(upstream.headers['content-length']) >
                    limits.responseBytes)
        ) {
            upstream.destroy()
            fail(502)
            return
        }
        const responseHeaders = selectHeaders(upstream.headers, [
            'content-type',
            'content-language',
            'content-disposition'
        ])
        res.writeHead(upstream.statusCode!, {
            ...responseHeaders,
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "sandbox; default-src 'none'"
        })
        await pipeline(upstream, limitBytes(limits.responseBytes), res, {
            signal: abort.signal
        })
    } catch {
        fail(failure)
    } finally {
        clearTimeout(timer)
        req.unpipe(upload)
        upload.destroy()
        stop()
        req.off('aborted', stop)
        req.off('error', stop)
        res.off('close', stop)
    }
}
