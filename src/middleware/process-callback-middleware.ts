import {ensureCookies} from '../cookies'
import type {Client} from 'openid-client'
import {DefaultErrorResponse, qsOfErrorResponse} from '../status'
import type {Context} from '../context'
import type {Options} from '../options'
import type {SessionStore} from '../session'
import {localPath, pathsMatch, redirectResponse} from './util'
import type {OpenIdClientMiddleware} from './types'

export const processCallbackMiddleware = (
    client: Client,
    pathname: string,
    options: Options,
    sessionStore: SessionStore
): OpenIdClientMiddleware => {
    return async (ctx: Context): Promise<Context> => {
        const {errorPagePath} = options.clientServerOptions
        try {
            if (pathsMatch(ctx.url, pathname)) {
                if (!ctx.sessionId) {
                    throw new Error('invalid session')
                }

                const session = await sessionStore.get(ctx.sessionId)

                if (!session) {
                    throw new Error('invalid session')
                }

                const {csrfString, codeVerifier, nonce} = session

                if (!csrfString) {
                    throw new Error('invalid session')
                }

                if (codeVerifier) {
                    ctx.log.debug('processing callback with code_verifier')
                }

                const redirectUrl =
                    session.securedPathFromUrl ?? session.fromUrl ?? '/'

                const callbackParameters = client.callbackParams(ctx.req)

                await sessionStore.set(ctx.sessionId, {
                    nonce: null,
                    securedPathFromUrl: null,
                    fromUrl: null,
                    csrfString: null,
                    codeVerifier: null
                })

                const redirectUri = client.metadata.redirect_uris
                    ? client.metadata.redirect_uris[0]
                    : undefined

                if (
                    options.clientServerOptions.enableOauth2 ||
                    (options.clientServerOptions.scope &&
                        !options.clientServerOptions.scope
                            .split(/\s+/)
                            .includes('openid'))
                ) {
                    ctx.tokenSet = await client.oauthCallback(
                        redirectUri,
                        callbackParameters,
                        {
                            state: csrfString,
                            response_type:
                                options.clientMetadata.response_types?.[0] ??
                                'code',
                            code_verifier: codeVerifier ?? undefined
                        }
                    )
                } else {
                    ctx.tokenSet = await client.callback(
                        redirectUri,
                        callbackParameters,
                        {
                            nonce: nonce ?? undefined,
                            state: csrfString,
                            response_type:
                                options.clientMetadata.response_types?.[0] ??
                                'code',
                            code_verifier: codeVerifier ?? undefined
                        }
                    )
                }

                const previousId = ctx.sessionId
                if (!(await sessionStore.get(previousId)))
                    throw new Error('Session ended')
                await sessionStore.destroy(previousId)
                ctx.sessionId = ensureCookies(
                    ctx.req,
                    ctx.res,
                    options.sessionOptions,
                    true
                )
                await sessionStore.set(ctx.sessionId, {
                    tokenSet: ctx.tokenSet,
                    sessionState: callbackParameters.session_state ?? null
                })

                redirectResponse(localPath(redirectUrl), ctx.res)
                ctx.done = true
                return ctx
            }
        } catch (error) {
            ctx.done = true
            ctx.log.error('Unable to complete sign-in')
            redirectResponse(
                `${errorPagePath}?${qsOfErrorResponse(DefaultErrorResponse)}`,
                ctx.res
            )
            return ctx
        }

        return ctx
    }
}
