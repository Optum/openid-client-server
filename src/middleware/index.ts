import type {IncomingMessage, ServerResponse} from 'node:http'
import {randomBytes} from 'node:crypto'
import type {Logger} from 'pino'
import type {createIdentity} from '../identity'
import {sessionCookie} from '../cookies'
import {canonicalPath, pagePaths, returnPath, subtree} from '../routes'
import type {Options} from '../options'
import type {Session, SessionStore} from '../session'
import {
    AccessDeniedErrorResponse,
    DefaultErrorResponse,
    qsOfErrorResponse
} from '../status'
import {executeRequest, proxyRoutes} from './proxy-middleware'
import {redirectResponse, sendJsonResponse} from './util'

export function createMiddleware(
    options: Options,
    store: SessionStore,
    identity: Awaited<ReturnType<typeof createIdentity>>,
    log: Logger
) {
    const server = options.clientServerOptions
    const [signin, callback, processCallback, signout, profile, errorPage] = [
        server.signInPath,
        server.callbackPath,
        server.processCallbackPath,
        server.signOutPath,
        server.userInfoPath,
        server.errorPagePath
    ].map(canonicalPath)
    if (
        new Set([
            signin,
            callback,
            processCallback,
            signout,
            profile,
            errorPage
        ]).size !== 6
    )
        throw new Error('application endpoints must be unique')
    const routes = proxyRoutes(options.proxyOptions)
    const secured = (server.securedPaths ?? []).map(canonicalPath)
    const protectedAliases = new Set(secured.flatMap(pagePaths))
    const {origin} = identity

    async function activeTokens(session?: Session) {
        const tokens = session?.tokens
        if (!session || !tokens || !identity.accepts(tokens)) return
        if (tokens.expiresAt === undefined || tokens.expiresAt > Date.now())
            return tokens
        if (!tokens.refreshToken) return
        const claimed = await store.replace(session, {
            transaction: session.transaction,
            tokens: {...tokens, refreshToken: undefined}
        })
        if (!claimed) return
        const fresh = await identity.refresh(tokens)
        return (
            await store.replace(claimed, {
                transaction: session.transaction,
                tokens: fresh
            })
        )?.tokens
    }

    return async function handle(
        req: IncomingMessage,
        res: ServerResponse,
        path: string,
        url: URL
    ): Promise<boolean> {
        const route = routes.find(route => subtree(path, route.path))
        const protectedPage = pagePaths(path).some(
            page =>
                protectedAliases.has(page) ||
                secured.some(base => subtree(page, base))
        )
        const builtin = [
            signin,
            callback,
            processCallback,
            signout,
            profile
        ].includes(path)
        if (path === errorPage || (!builtin && !route && !protectedPage))
            return false
        res.setHeader('cache-control', 'no-store')
        if (builtin) res.setHeader('referrer-policy', 'no-referrer')
        const method = req.method
        const allowed = builtin
            ? path === signout
                ? ['POST']
                : ['GET']
            : route
              ? ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE']
              : undefined
        if (allowed && (!method || !allowed.includes(method))) {
            res.writeHead(405, {allow: allowed.join(', ')})
            res.end()
            return true
        }
        if (
            (path === signout ||
                (route && !['GET', 'HEAD', 'OPTIONS'].includes(method!))) &&
            req.headers.origin !== origin
        ) {
            res.writeHead(403)
            res.end()
            return true
        }
        if (path === callback) {
            // A document on the application origin restores Strict cookies for the callback.
            const nonce = randomBytes(16).toString('base64')
            res.writeHead(200, {
                'content-type': 'text/html; charset=utf-8',
                'content-security-policy':
                    "default-src 'none'; script-src 'nonce-" +
                    nonce +
                    "'; frame-ancestors 'none'"
            })
            res.end(
                '<script nonce="' +
                    nonce +
                    '">location.replace(' +
                    JSON.stringify(processCallback) +
                    '+location.search)</script>'
            )
            return true
        }
        const cookie = sessionCookie(
            req,
            res,
            options.sessionOptions,
            origin.startsWith('https://') || undefined
        )
        const id = cookie.read()
        if (path === signout) {
            if (id) await store.destroy(id)
            cookie.write(null)
            redirectResponse(returnPath(server.signedOutPage, origin), res)
            return true
        }
        const session = id ? await store.get(id) : undefined
        if (path === signin || path === processCallback) {
            try {
                if (path === signin) {
                    const returnTo = returnPath(
                        url.searchParams.get('returnTo') ?? req.headers.referer,
                        origin
                    )
                    const {transaction, url: authorize} =
                        await identity.begin(returnTo)
                    const pending = session
                        ? await store.replace(session, {
                              tokens: session.tokens,
                              transaction
                          })
                        : await store.create({transaction})
                    if (!pending) throw new Error('session changed')
                    cookie.write(pending.sessionId)
                    redirectResponse(authorize, res)
                } else {
                    const txn = session?.transaction
                    if (
                        !session ||
                        !txn ||
                        txn.expiresAt <= Date.now() ||
                        txn.state !== url.searchParams.get('state')
                    )
                        throw new Error('invalid transaction')
                    const consumed = await store.replace(session, {
                        tokens: session.tokens
                    })
                    if (!consumed) throw new Error('transaction changed')
                    const tokens = await identity.exchange(url.search, txn)
                    const authenticated = await store.replace(
                        consumed,
                        {tokens},
                        true
                    )
                    if (!authenticated) throw new Error('session changed')
                    cookie.write(authenticated.sessionId)
                    redirectResponse(returnPath(txn.returnTo, origin), res)
                }
            } catch {
                log.warn('login request declined')
                redirectResponse(
                    server.errorPagePath +
                        '?' +
                        qsOfErrorResponse(DefaultErrorResponse),
                    res
                )
            }
            return true
        }
        let tokens
        try {
            tokens = await activeTokens(session)
        } catch {
            log.warn('session refresh declined')
        }
        if (path === profile || route) {
            if (!tokens) sendJsonResponse(401, AccessDeniedErrorResponse, res)
            else if (path === profile) {
                try {
                    sendJsonResponse(200, await identity.profile(tokens), res)
                } catch {
                    log.warn('profile request declined')
                    sendJsonResponse(401, AccessDeniedErrorResponse, res)
                }
            } else if (route) {
                const token = route.useIdToken
                    ? tokens.idToken
                    : tokens.accessToken
                if (token) await executeRequest(req, res, route, url, token)
                else sendJsonResponse(401, AccessDeniedErrorResponse, res)
            }
            return true
        }
        if (tokens) return false
        redirectResponse(
            server.signInPath +
                '?returnTo=' +
                encodeURIComponent(returnPath(req.url, origin)),
            res
        )
        return true
    }
}
