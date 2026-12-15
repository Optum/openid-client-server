import {refreshSession} from './refresh'
import {AccessDeniedErrorResponse} from '../status'
import type {Context} from '../context'
import type {OpenIdClientMiddleware, ProxyParams} from './types'
import {executeRequest, sendJsonResponse} from './util'

export const proxyMiddleware = (
    proxyParameters: ProxyParams
): OpenIdClientMiddleware => {
    const {
        host,
        pathname,
        excludeCookie,
        excludeOriginHeaders,
        useIdToken,
        maxRequestBytes,
        maxResponseBytes,
        timeoutMs,
        sessionStore,
        client
    } = proxyParameters
    const {status_code: accessDeniedStatusCode} = AccessDeniedErrorResponse
    const proxyPath = pathname.trim().replace(/\/$/, '')
    const route = proxyPath.toLowerCase()
    return async (ctx: Context): Promise<Context> => {
        const requestPath = ctx.url.pathname?.toLowerCase()
        if (requestPath === route || requestPath?.startsWith(`${route}/`)) {
            if (!ctx.sessionId) {
                sendJsonResponse(
                    accessDeniedStatusCode,
                    AccessDeniedErrorResponse,
                    ctx.res
                )
                ctx.done = true
                return ctx
            }

            const session = await sessionStore.get(ctx.sessionId)

            if (!session || !session.tokenSet) {
                sendJsonResponse(
                    accessDeniedStatusCode,
                    AccessDeniedErrorResponse,
                    ctx.res
                )
                ctx.done = true
                return ctx
            }

            if (session.tokenSet.expired()) {
                ctx.log.debug('token is expired')

                if (session.tokenSet.refresh_token) {
                    session.tokenSet = await refreshSession(
                        sessionStore,
                        ctx.sessionId,
                        client,
                        session.tokenSet
                    )
                } else {
                    sendJsonResponse(
                        accessDeniedStatusCode,
                        AccessDeniedErrorResponse,
                        ctx.res
                    )
                    ctx.done = true
                    return ctx
                }
            }

            let token = session.tokenSet.access_token

            if (useIdToken) {
                token = session.tokenSet.id_token
            }

            if (!token) {
                sendJsonResponse(
                    accessDeniedStatusCode,
                    AccessDeniedErrorResponse,
                    ctx.res
                )
                ctx.done = true
                return ctx
            }

            await executeRequest({
                token,
                excludeCookie,
                excludeOriginHeaders,
                host,
                pathname: proxyPath,
                ctx,
                maxRequestBytes,
                maxResponseBytes,
                timeoutMs,
                method: String(ctx.req.method)
            })

            ctx.done = true
            return ctx
        }

        return ctx
    }
}
