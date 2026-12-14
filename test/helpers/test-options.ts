import type {Options} from '../../src/options'

export const origin = 'http://app.example'
export const issuer = 'https://issuer.example'
export const testOptions: Options = {
    clientServerOptions: {
        discoveryEndpoint: issuer,
        signInPath: '/openid/signin',
        callbackPath: '/openid/callback',
        processCallbackPath: '/openid/process-callback',
        signOutPath: '/openid/signout',
        userInfoPath: '/openid/userinfo',
        errorPagePath: '/openid-error',
        securedPaths: ['/private'],
        enablePKCE: true,
        enableOauth2: false,
        authorizationEndpoint: issuer + '/authorize',
        tokenEndpoint: issuer + '/token',
        userInfoEndpoint: issuer + '/profile'
    },
    sessionOptions: {
        sessionKeys: ['fixture-signing-key'],
        sessionName: 'sid',
        sameSite: true
    },
    clientMetadata: {
        client_id: 'fixture-client',
        redirect_uris: [origin + '/openid/callback']
    },
    loggerOptions: {level: 'silent'},
    proxyOptions: {proxyPaths: [], proxyHosts: []}
}
