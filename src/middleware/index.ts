import type {Client, IssuerMetadata} from 'openid-client'
import type {GetPublicKeyOrSecret, Secret, VerifyCallback} from 'jsonwebtoken'
import {verify as jwtVerify} from 'jsonwebtoken'
import type {Pipeline} from 'p-pipe'
import createAsyncPipe from 'p-pipe'
import jwksClient from 'jwks-rsa'
import ms from 'ms'
import type {Context} from '../context'
import type {Options} from '../options'
import type {SessionStore} from '../session'
import {createUserInfoFromJwtService, withBreaker} from './util'

import type {OpenIdClientMiddleware} from './types'
import {callbackMiddleware} from './callback-middleware'
import {cookiesMiddleware} from './cookies-middleware'
import {processCallbackMiddleware} from './process-callback-middleware'
import {proxyMiddleware} from './proxy-middleware'
import {signInMiddleware} from './signin-middleware'
import {signOutMiddleware} from './signout-middleware'
import {userInfoMiddleware} from './userinfo-middleware'

export const createMiddleware = (
    issuerMetadata: IssuerMetadata,
    client: Client,
    options: Options,
    sessionStore: SessionStore
): Pipeline<Context, Context> => {
    const {clientServerOptions, proxyOptions} = options
    const {
        signInPath,
        callbackPath,
        userInfoPath,
        signOutPath,
        processCallbackPath
    } = clientServerOptions

    if (!issuerMetadata.jwks_uri && !options.clientServerOptions.enableOauth2) {
        throw new Error('issuer must support jwks_uri')
    }

    const userInfoFromJwtService = createUserInfoFromJwtService(
        jwksClient({
            cache: true,
            cacheMaxEntries: 5,
            rateLimit: true,
            cacheMaxAge: ms('8hr'),
            jwksUri: String(issuerMetadata.jwks_uri)
        }),
        (
            token: string,
            secretOrPublicKey: Secret | GetPublicKeyOrSecret,
            callback?: VerifyCallback
        ): void => {
            jwtVerify(token, secretOrPublicKey, callback)
        }
    )

    const coreMiddlewares: OpenIdClientMiddleware[] = [
        withBreaker(
            cookiesMiddleware(options, sessionStore),
            options,
            'cookieMiddleware'
        ),
        withBreaker(
            signInMiddleware(client, signInPath, options, sessionStore),
            options,
            'signInMiddleware'
        ),
        withBreaker(
            callbackMiddleware(
                client,
                callbackPath,
                processCallbackPath,
                options
            ),
            options,
            'callbackMiddleware'
        ),
        withBreaker(
            processCallbackMiddleware(
                client,
                processCallbackPath,
                options,
                sessionStore
            ),
            options,
            'processCallbackMiddleware'
        ),
        withBreaker(
            signOutMiddleware(signOutPath, options, sessionStore),
            options,
            'signOutMiddleware'
        ),
        withBreaker(
            userInfoMiddleware({
                client,
                pathname: userInfoPath,
                sessionStore,
                options,
                userInfoFromJwtService
            }),
            options,
            'userInfoMiddleware'
        )
    ]

    const corePipeline = createAsyncPipe(...coreMiddlewares) as Pipeline<
        Context,
        Context
    >

    const proxyMiddlewares: OpenIdClientMiddleware[] = []

    const {maxRequestBytes, maxResponseBytes, timeoutMs} = proxyOptions
    for (const limit of [maxRequestBytes, maxResponseBytes, timeoutMs]) {
        if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
            throw new Error('Expected a positive integer proxy limit')
    }
    if (proxyOptions.proxyPaths.length !== proxyOptions.proxyHosts.length) {
        throw new Error('Each proxy path requires a host')
    }
    for (const flags of [
        proxyOptions.excludeCookie,
        proxyOptions.excludeOriginHeaders,
        proxyOptions.useIdToken
    ]) {
        if (flags?.length && flags.length !== proxyOptions.proxyPaths.length) {
            throw new Error('Provide one flag per proxy path')
        }
    }
    for (const [i, proxyPath] of proxyOptions.proxyPaths.entries()) {
        const proxyHost = proxyOptions.proxyHosts[i]
        const target = new URL(proxyHost)
        if (
            !proxyPath.trim().startsWith('/') ||
            !['http:', 'https:'].includes(target.protocol) ||
            target.username ||
            target.password
        )
            throw new Error('Invalid proxy configuration')
        const excludeCookie = proxyOptions.excludeCookie?.[i] ?? false
        const excludeOriginHeaders =
            proxyOptions.excludeOriginHeaders?.[i] ?? false
        const useIdToken = proxyOptions.useIdToken?.[i] ?? false
        proxyMiddlewares.push(
            withBreaker(
                proxyMiddleware({
                    host: proxyHost,
                    maxRequestBytes,
                    maxResponseBytes,
                    timeoutMs,
                    pathname: proxyPath,
                    excludeCookie,
                    excludeOriginHeaders,
                    useIdToken,
                    sessionStore,
                    client
                }),
                options,
                `proxyMiddleware ${proxyPath}:${proxyHost}`
            )
        )
    }

    if (proxyMiddlewares.length > 0) {
        const proxyPipeline = createAsyncPipe(...proxyMiddlewares) as Pipeline<
            Context,
            Context
        >

        return createAsyncPipe(corePipeline, proxyPipeline)
    }

    return corePipeline
}
