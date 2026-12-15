import {refreshSession} from './refresh'
import {AccessDeniedErrorResponse} from '../status'
import type {Context} from '../context'
import type {OpenIdClientMiddleware, UserInfoParams} from './types'
import {pathsMatch, sendJsonResponse} from './util'

export const userInfoMiddleware = (
    userInfoParameters: UserInfoParams
): OpenIdClientMiddleware => {
    const {status_code: accessDeniedStatusCode} = AccessDeniedErrorResponse
    return async (ctx: Context): Promise<Context> => {
        const {
            client,
            pathname,
            sessionStore,
            options,
            userInfoFromJwtService: {userInfoFromJwt}
        } = userInfoParameters
        try {
            if (pathsMatch(ctx.url, pathname)) {
                ctx.done = true
                ctx.res.setHeader('Cache-Control', 'no-store')
                if (!ctx.sessionId) {
                    sendJsonResponse(
                        accessDeniedStatusCode,
                        AccessDeniedErrorResponse,
                        ctx.res
                    )
                    return ctx
                }

                const session = await sessionStore.get(ctx.sessionId)

                if (!session || !session.tokenSet) {
                    sendJsonResponse(
                        accessDeniedStatusCode,
                        AccessDeniedErrorResponse,
                        ctx.res
                    )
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
                        session.userInfo = undefined
                    } else {
                        sendJsonResponse(
                            accessDeniedStatusCode,
                            AccessDeniedErrorResponse,
                            ctx.res
                        )
                        return ctx
                    }
                }

                if (session.userInfo) {
                    ctx.log.trace(
                        'userinfo returning via userInfo object in session'
                    )
                    sendJsonResponse(200, session.userInfo, ctx.res)
                    return ctx
                }

                if (options.clientServerOptions.enableOauth2) {
                    const userInfo = await client.userinfo(
                        String(session.tokenSet.access_token)
                    )

                    await sessionStore.set(ctx.sessionId, {userInfo})

                    sendJsonResponse(200, userInfo, ctx.res)
                    return ctx
                }

                if (
                    options.clientServerOptions.scope &&
                    !options.clientServerOptions.scope
                        .split(/\s+/)
                        .includes('openid') &&
                    !options.clientServerOptions.enableOauth2
                ) {
                    ctx.log.trace(
                        'userinfo returning via access_token object in oauthMode'
                    )
                    const userInfo = await userInfoFromJwt(
                        String(session.tokenSet.access_token)
                    )

                    await sessionStore.set(ctx.sessionId, {userInfo})

                    sendJsonResponse(200, userInfo, ctx.res)
                    return ctx
                }

                ctx.log.trace(
                    'merging userinfo from access_token and returning via id_token client.userinfo'
                )
                const userInfo = await client.userinfo(
                    String(session.tokenSet.access_token)
                )

                const additionalInfo = await userInfoFromJwt(
                    String(session.tokenSet.id_token)
                )

                if (!userInfo.sub || userInfo.sub !== additionalInfo.sub) {
                    throw new Error('Unexpected profile subject')
                }
                const mergedUserInfo = {...userInfo, ...additionalInfo}

                await sessionStore.set(ctx.sessionId, {
                    userInfo: mergedUserInfo
                })

                sendJsonResponse(200, mergedUserInfo, ctx.res)
            }

            return ctx
        } catch (error) {
            ctx.done = true
            ctx.log.error('error retrieving userinfo')
            sendJsonResponse(
                accessDeniedStatusCode,
                AccessDeniedErrorResponse,
                ctx.res
            )
            return ctx
        }
    }
}
