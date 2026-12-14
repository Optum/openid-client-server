import type {IncomingMessage, ServerResponse} from 'http'
import type {UrlWithParsedQuery} from 'url'
import sinon, {stubInterface} from 'ts-sinon'
import type {Client} from 'openid-client'
import type {Logger} from 'pino'
import test from 'ava'
import * as util from '../../../src/middleware/util'

import {MemorySessionStore} from '../../../src/session'
import {createContext} from '../../../src/context'
import {proxyMiddleware} from '../../../src/middleware/proxy-middleware'

const sendJsonResponseStub = sinon.stub(util, 'sendJsonResponse')

test('proxyMiddlware should throw access denied when no session id is present', async t => {
    const clientStub = stubInterface<Client>()
    const store = new MemorySessionStore()
    const host = 'http://unit-test:0000'
    const pathname = '/unit-test-proxy'
    const excludeCookie = false
    const excludeOriginHeaders = false
    const useIdToken = false

    const proxy = proxyMiddleware({
        host,
        pathname,
        excludeCookie,
        excludeOriginHeaders,
        useIdToken,
        sessionStore: store,
        client: clientStub
    })

    const requestStub = stubInterface<IncomingMessage>()
    const resStub = stubInterface<ServerResponse>()
    const urlStub = stubInterface<UrlWithParsedQuery>()
    const loggerStub = stubInterface<Logger>()
    urlStub.pathname = pathname

    let ctx = createContext(requestStub, resStub, urlStub, loggerStub)

    ctx = await proxy(ctx)

    t.true(ctx.done)
    t.true(sendJsonResponseStub.calledOnce)
    sendJsonResponseStub.reset()
})

test('proxyMiddleware should skip a path that only shares the route prefix', async t => {
    const proxy = proxyMiddleware({
        host: 'http://unit-test',
        pathname: '/api',
        excludeCookie: false,
        excludeOriginHeaders: false,
        useIdToken: false,
        sessionStore: new MemorySessionStore(),
        client: stubInterface<Client>()
    })
    const url = stubInterface<UrlWithParsedQuery>()
    url.pathname = '/api-other/widgets'
    const ctx = createContext(
        stubInterface<IncomingMessage>(),
        stubInterface<ServerResponse>(),
        url,
        stubInterface<Logger>()
    )

    t.false((await proxy(ctx)).done)
})
