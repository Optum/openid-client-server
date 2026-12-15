import qs from 'qs'
import {DefaultErrorResponse, qsOfErrorResponse} from '../status'

import type {Context} from '../context'
import type {Options} from '../options'
import type {SessionStore} from '../session'
import {clearCookies} from '../cookies'
import type {OpenIdClientMiddleware} from './types'
import {pathsMatch, redirectResponse} from './util'

export const signOutMiddleware = (
    pathname: string,
    options: Options,
    sessionStore: SessionStore
): OpenIdClientMiddleware => {
    return async (ctx: Context): Promise<Context> => {
        const {errorPagePath} = options.clientServerOptions
        try {
            if (pathsMatch(ctx.url, pathname)) {
                ctx.done = true

                const loggedOutPage =
                    options.clientServerOptions.signedOutPage ?? '/'

                const {session_state} = qs.parse(ctx.url.search ?? '', {
                    ignoreQueryPrefix: true
                })
                if (typeof session_state === 'string' && session_state) {
                    const session = await sessionStore.getByPair(
                        'sessionState',
                        session_state
                    )
                    if (
                        !ctx.sessionId ||
                        session?.sessionId !== ctx.sessionId
                    ) {
                        redirectResponse(loggedOutPage, ctx.res)
                        return ctx
                    }
                }
                if (ctx.sessionId) {
                    await sessionStore.destroy(ctx.sessionId)
                    clearCookies(ctx.req, ctx.res, options.sessionOptions)
                }
                redirectResponse(loggedOutPage, ctx.res)
                return ctx
            }
        } catch (error) {
            ctx.log.error('Unable to sign out')
            redirectResponse(
                `${errorPagePath}?${qsOfErrorResponse(DefaultErrorResponse)}`,
                ctx.res
            )
            return ctx
        }

        return ctx
    }
}
