import type {IncomingMessage, ServerResponse} from 'http'
import type {UrlWithParsedQuery} from 'url'
import {URL} from 'url'
import type {
    GetPublicKeyOrSecret,
    JwtHeader,
    Secret,
    SigningKeyCallback,
    VerifyCallback,
    VerifyErrors
} from 'jsonwebtoken'
import type {Headers} from 'node-fetch'
import fetch from 'node-fetch'

import type {UserinfoResponse} from 'openid-client'
import type jwksClient from 'jwks-rsa'
import type {Context} from '../context'
import type {ErrorResponse} from '../status'
import {DefaultErrorResponse} from '../status'
import type {Json} from '../json'
import type {Options} from '../options'
import type {
    ExecuteProxyRequestParams,
    OpenIdClientMiddleware,
    UserInfoFromJwtService
} from './types'

export const clone = (json: any): any => JSON.parse(JSON.stringify(json))
const {status_code: defaultErrorResponseStatusCode} = DefaultErrorResponse

export const redirectResponse = (
    location: string,
    res: ServerResponse
): void => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.writeHead(302, {
        Location: location
    })

    res.end()
}

export const sendJsonResponse = (
    status: number,
    json: Json | UserinfoResponse | ErrorResponse,
    res: ServerResponse
): void => {
    const payload = JSON.stringify(json)
    sendResponse(
        status,
        {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(payload)
        },
        payload,
        res
    )
}

export const sendResponse = (
    status: number,
    headers: any,
    payload: any,
    res: ServerResponse
): void => {
    if (headers.raw) {
        headers = clone(headers.raw())
    }

    res.writeHead(status, headers)
    res.end(payload)
}

export const showResponse = (
    status: number,
    payload: any,
    res: ServerResponse
): void => {
    res.statusCode = status
    res.end(payload)
}

export const pathsMatch = (
    url: UrlWithParsedQuery,
    pathname: string
): boolean => {
    if (url.pathname) {
        const route = pathname.trim().toLowerCase().replace(/\/$/, '')
        const path = url.pathname.toLowerCase()
        return path === route || path.startsWith(route + '/')
    }

    return false
}

export const createUserInfoFromJwtService = (
    jwksClientInstance: jwksClient.JwksClient,
    jwtVerify: (
        token: string,
        secretOrPublicKey: Secret | GetPublicKeyOrSecret,
        callback?: VerifyCallback
    ) => void
): UserInfoFromJwtService => ({
    async userInfoFromJwt(token: string): Promise<Json> {
        return new Promise((resolve, reject) => {
            function getKey(
                header: JwtHeader,
                callback: SigningKeyCallback
            ): void {
                if (!header.kid || !header.alg) {
                    reject(new Error('invalid jwt header'))
                    return
                }

                jwksClientInstance.getSigningKey(
                    header.kid,
                    (
                        error: Error | null,
                        key: jwksClient.SigningKey | undefined
                    ): void => {
                        if (error || !key) {
                            callback(error ?? new Error('Missing signing key'))
                            return
                        }
                        callback(null, key.getPublicKey())
                    }
                )
            }

            jwtVerify(
                token,
                getKey,
                // @ts-ignore
                (
                    error: VerifyErrors | null,
                    decoded: Record<string, unknown> | undefined
                ): void => {
                    if (error) {
                        reject(error)
                        return
                    }

                    resolve(decoded as Json)
                }
            )
        })
    }
})

class BodyTooLarge extends Error {}

const readBody = (request: IncomingMessage, limit: number): Promise<Buffer> =>
    new Promise((resolve, reject) => {
        const chunks: Buffer[] = []
        let bytes = 0
        request.on('error', reject)
        request.on('aborted', () => reject(new Error('Request aborted')))
        request.on('data', (chunk: Buffer) => {
            if (bytes > limit) return
            bytes += chunk.length
            if (bytes > limit) {
                chunks.length = 0
                reject(new BodyTooLarge())
                return
            }
            chunks.push(chunk)
        })
        request.on('end', () => resolve(Buffer.concat(chunks)))
    })

export const parseBody = async (request: IncomingMessage): Promise<string> =>
    (await readBody(request, 32 * 1024 * 1024)).toString()

export const withBreaker = (
    mw: OpenIdClientMiddleware,
    options: Options,
    name: string
): OpenIdClientMiddleware => {
    return async (ctx: Context): Promise<Context> => {
        if (ctx.url.pathname) {
            const {errorPagePath} = options.clientServerOptions

            if (pathsMatch(ctx.url, errorPagePath)) {
                ctx.log.trace(
                    `skipping ${name} with path ${ctx.url.pathname} on error page match`
                )
                return ctx
            }

            if (ctx.done) {
                ctx.log.trace(
                    `skipping ${name} with path ${
                        ctx.url.pathname
                    } on done ${String(ctx.done)}`
                )
                return ctx
            }

            ctx.log.trace(`invoking ${name} with path ${ctx.url.pathname}`)
            return mw(ctx)
        }

        return ctx
    }
}

export const localPath = (path: string): string =>
    /^\/(?![\/\\])/.test(path) && !/[\x00-\x1f]/.test(path) ? path : '/'

export const pathFromReferer = (referer: string): string => {
    const refererUrl = new URL(referer)

    return localPath(refererUrl.pathname + refererUrl.search)
}

export const executeRequest = async (
    executeParameters: ExecuteProxyRequestParams
): Promise<void> => {
    const {
        token,
        excludeCookie,
        excludeOriginHeaders,
        host,
        pathname,
        ctx,
        method
    } = executeParameters
    const {headers} = ctx.req
    let body: Buffer | undefined
    let normalizedMethod = method.trim().toLowerCase()
    const includeBody =
        normalizedMethod === 'post' ||
        normalizedMethod === 'put' ||
        normalizedMethod === 'patch' ||
        normalizedMethod === 'delete'

    const requestHeaders = excludeOriginHeaders ? {} : clone(headers)
    const transportHeaders = [
        'connection',
        'keep-alive',
        'transfer-encoding',
        'upgrade',
        'te',
        'trailer',
        'proxy-authorization',
        'proxy-authenticate',
        'content-length',
        'expect'
    ]
    for (const header of transportHeaders) delete requestHeaders[header]

    requestHeaders.authorization = `Bearer ${token}`

    if (excludeCookie) {
        delete requestHeaders.cookie
    }

    try {
        if (includeBody)
            body = await readBody(
                ctx.req,
                executeParameters.maxRequestBytes ?? 32 * 1024 * 1024
            )
        let requestUrl = new URL(host)
        const requestPath = (ctx.url.pathname ?? '').slice(pathname.length)
        if (requestPath) {
            const basePath = requestUrl.pathname.replace(/\/$/, '')
            requestUrl.pathname = `${basePath}${requestPath}`
        }
        requestUrl.search = ctx.url.search ?? requestUrl.search
        requestHeaders.host = requestUrl.host

        const signal = AbortSignal.timeout(executeParameters.timeoutMs ?? 30000)
        for (let redirects = 0; ; redirects++) {
            const response = await fetch(requestUrl.href, {
                method: normalizedMethod,
                headers: requestHeaders as Headers,
                body:
                    includeBody && normalizedMethod !== 'get'
                        ? body
                        : undefined,
                redirect: 'manual',
                compress: false,
                size: executeParameters.maxResponseBytes ?? 64 * 1024 * 1024,
                signal
            })
            const location = response.headers.get('location')
            if (
                location &&
                [301, 302, 303, 307, 308].includes(response.status)
            ) {
                response.body
                    .on('error', () =>
                        ctx.log.debug('Redirect body ended early')
                    )
                    .resume()
                const next = new URL(location, requestUrl)
                if (
                    redirects >= 20 ||
                    next.origin !== requestUrl.origin ||
                    next.username ||
                    next.password
                ) {
                    showResponse(502, 'Bad Gateway', ctx.res)
                    return
                }
                if (
                    response.status === 303 ||
                    ([301, 302].includes(response.status) &&
                        normalizedMethod === 'post')
                ) {
                    normalizedMethod = 'get'
                }
                requestUrl = next
                continue
            }
            for (const header of transportHeaders)
                response.headers.delete(header)
            sendResponse(
                response.status,
                response.headers,
                await response.buffer(),
                ctx.res
            )
            return
        }
    } catch (error) {
        if (error instanceof BodyTooLarge) {
            showResponse(413, 'Payload Too Large', ctx.res)
            return
        }
        ctx.log.error('Error sending proxy request')
        sendJsonResponse(
            defaultErrorResponseStatusCode,
            DefaultErrorResponse,
            ctx.res
        )
    }
}
