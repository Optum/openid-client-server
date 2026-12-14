import * as oidc from 'openid-client'
import type {Options} from './options'
import type {Profile, Tokens, Transaction} from './session'

function httpsEndpoint(value: string): URL {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.hash)
        throw new Error('invalid provider endpoint')
    return url
}

function oauthSubject(profile: Profile): string {
    const id = profile.sub ?? profile.id
    if (
        (typeof id === 'string' && id) ||
        (typeof id === 'number' && Number.isSafeInteger(id))
    )
        return String(id)
    throw new Error('missing profile subject')
}

export async function createIdentity(options: Options) {
    const server = options.clientServerOptions
    const metadata = options.clientMetadata
    if (
        metadata.id_token_encrypted_response_alg ||
        metadata.userinfo_encrypted_response_alg ||
        metadata.request_object_encryption_alg ||
        metadata.request_object_signing_alg ||
        metadata.tls_client_certificate_bound_access_tokens
    )
        throw new Error('unsupported client metadata for code flow')
    const redirect = metadata.redirect_uris?.[0]
    if (typeof redirect !== 'string')
        throw new Error('configure a registered redirect URI')
    const redirectUri = new URL(redirect)
    if (
        !['https:', 'http:'].includes(redirectUri.protocol) ||
        redirectUri.username ||
        redirectUri.password ||
        redirectUri.hash ||
        redirectUri.search ||
        redirectUri.pathname !== server.callbackPath
    )
        throw new Error('invalid redirect URI')
    if (metadata.response_types?.some(type => type !== 'code'))
        throw new Error('only code flow is supported')
    const scope = server.scope ?? (server.enableOauth2 ? '' : 'openid')
    const openid = scope.split(/\s+/).includes('openid')
    if (server.enableOauth2 && openid)
        throw new Error('configure discovery for OpenID Connect')
    const method =
        metadata.token_endpoint_auth_method ??
        (metadata.client_secret ? 'client_secret_basic' : 'none')
    const auth =
        method === 'client_secret_basic'
            ? oidc.ClientSecretBasic(metadata.client_secret)
            : method === 'client_secret_post'
              ? oidc.ClientSecretPost(metadata.client_secret)
              : method === 'none'
                ? oidc.None()
                : undefined
    if (!auth) throw new Error('unsupported client authentication method')

    let config: oidc.Configuration
    if (server.enableOauth2) {
        const authorization = httpsEndpoint(server.authorizationEndpoint)
        config = new oidc.Configuration(
            {
                issuer: authorization.origin,
                authorization_endpoint: authorization.href,
                token_endpoint: httpsEndpoint(server.tokenEndpoint).href,
                userinfo_endpoint: httpsEndpoint(server.userInfoEndpoint ?? '')
                    .href
            },
            metadata.client_id,
            metadata,
            auth
        )
    } else {
        const issuer = httpsEndpoint(
            server.discoveryEndpoint.replace(
                /\/\.well-known\/openid-configuration\/?$/,
                ''
            )
        )
        config = await oidc.discovery(
            issuer,
            metadata.client_id,
            metadata,
            auth
        )
    }
    const provider = config.serverMetadata()
    if (openid) {
        if (!provider.jwks_uri) throw new Error('issuer must support jwks_uri')
        oidc.enableNonRepudiationChecks(config)
    } else if (!provider.userinfo_endpoint)
        throw new Error('OAuth profile endpoint required')
    config.timeout = 15

    async function oauthProfile(accessToken: string): Promise<Profile> {
        const response = await oidc.fetchProtectedResource(
            config,
            accessToken,
            httpsEndpoint(provider.userinfo_endpoint!),
            'GET',
            undefined,
            new Headers({accept: 'application/json'})
        )
        if (!response.ok || !response.body) {
            await response.body?.cancel()
            throw new Error('profile unavailable')
        }
        const reader = response.body.getReader()
        const chunks: Uint8Array[] = []
        let size = 0
        for (;;) {
            const {done, value} = await reader.read()
            if (done) break
            size += value.length
            if (size > 1024 * 1024) {
                await reader.cancel()
                throw new Error('profile too large')
            }
            chunks.push(value)
        }
        return JSON.parse(Buffer.concat(chunks).toString())
    }

    async function tokens(
        result: oidc.TokenEndpointResponse & oidc.TokenEndpointResponseHelpers,
        previous?: Tokens
    ): Promise<Tokens> {
        if (result.token_type.toLowerCase() !== 'bearer')
            throw new Error('unsupported token type')
        const claims = openid
            ? (result.claims() ?? previous?.claims)
            : undefined
        const subject = openid
            ? claims?.sub
            : oauthSubject(await oauthProfile(result.access_token))
        if (
            typeof subject !== 'string' ||
            !subject ||
            (previous &&
                (previous.subject !== subject ||
                    previous.issuer !== provider.issuer))
        )
            throw new Error('invalid subject')
        return {
            issuer: provider.issuer,
            clientId: metadata.client_id,
            subject,
            claims,
            accessToken: result.access_token,
            idToken: openid ? result.id_token : undefined,
            refreshToken: result.refresh_token ?? previous?.refreshToken,
            expiresAt:
                result.expires_in === undefined
                    ? undefined
                    : Date.now() + result.expires_in * 1000
        }
    }

    return {
        origin: redirectUri.origin,
        accepts(current: Tokens) {
            return (
                current.issuer === provider.issuer &&
                current.clientId === metadata.client_id &&
                Boolean(current.subject)
            )
        },
        async begin(returnTo: string) {
            const transaction: Transaction = {
                state: oidc.randomState(),
                returnTo,
                expiresAt: Date.now() + 5 * 60000
            }
            const params = new URLSearchParams({
                redirect_uri: redirect,
                response_type: 'code',
                state: transaction.state
            })
            if (scope) params.set('scope', scope)
            if (openid && metadata.default_max_age !== undefined)
                params.set('max_age', String(metadata.default_max_age))
            if (openid) {
                transaction.nonce = oidc.randomNonce()
                params.set('nonce', transaction.nonce)
            }
            if (server.enablePKCE !== false) {
                transaction.verifier = oidc.randomPKCECodeVerifier()
                params.set(
                    'code_challenge',
                    await oidc.calculatePKCECodeChallenge(transaction.verifier)
                )
                params.set('code_challenge_method', 'S256')
            }
            return {
                transaction,
                url: oidc.buildAuthorizationUrl(config, params).href
            }
        },
        async exchange(query: string, transaction: Transaction) {
            const callback = new URL(redirectUri)
            callback.search = query
            return tokens(
                await oidc.authorizationCodeGrant(config, callback, {
                    expectedState: transaction.state,
                    expectedNonce: transaction.nonce,
                    pkceCodeVerifier: transaction.verifier,
                    idTokenExpected: openid
                })
            )
        },
        async refresh(previous: Tokens) {
            return tokens(
                await oidc.refreshTokenGrant(config, previous.refreshToken!),
                previous
            )
        },
        async profile(current: Tokens) {
            if (current.issuer !== provider.issuer || !current.subject)
                throw new Error('invalid identity')
            if (openid)
                return provider.userinfo_endpoint
                    ? oidc.fetchUserInfo(
                          config,
                          current.accessToken,
                          current.subject
                      )
                    : current.claims
            const profile = await oauthProfile(current.accessToken)
            if (oauthSubject(profile) !== current.subject)
                throw new Error('invalid profile subject')
            return profile
        }
    }
}
