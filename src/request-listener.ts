import type {IncomingMessage, RequestListener, ServerResponse} from 'http'
import type {UrlWithParsedQuery} from 'url'
import {parse as parseQuery} from 'node:querystring'
import {EventEmitter} from 'events'
import pino from 'pino'
import type {Options} from './options'
import type {SessionStore} from './session'
import {createIdentity} from './identity'
import {createMiddleware} from './middleware'
import {canonicalPath} from './routes'

export const RequestListenerEvents = {
    STARTED: 'started',
    COMPLETED: 'completed',
    ERROR: 'error'
}
export const RequestListenerEventEmitter = new EventEmitter()
export type ContentHandler = (
    request: IncomingMessage,
    res: ServerResponse,
    parsedUrl?: UrlWithParsedQuery
) => Promise<void>

export async function createRequestListener(
    options: Options,
    store: SessionStore,
    handler?: ContentHandler
): Promise<RequestListener> {
    if (
        !options.sessionOptions.sessionKeys?.length ||
        options.sessionOptions.sessionKeys.some(key => !key.trim())
    )
        throw new Error('session keys are required')
    if (
        typeof store.create !== 'function' ||
        typeof store.replace !== 'function'
    )
        throw new Error('an atomic session store is required')
    const log = options.loggerDestination
        ? pino(options.loggerOptions, options.loggerDestination)
        : pino(options.loggerOptions)
    const identity = await createIdentity(options)
    const middleware = createMiddleware(options, store, identity, log)
    const emit = (event: string) => {
        if (
            options.clientServerOptions.emitEvents &&
            RequestListenerEventEmitter.listenerCount(event)
        )
            RequestListenerEventEmitter.emit(event)
    }
    return async (req, res) => {
        emit(RequestListenerEvents.STARTED)
        try {
            let path: string
            let url: URL
            try {
                if (
                    !req.url ||
                    req.url.includes('#') ||
                    /[\x00-\x20\x7f]/.test(req.url)
                )
                    throw new Error('invalid target')
                path = canonicalPath(req.url.split('?', 1)[0])
                url = new URL(req.url, identity.origin)
            } catch {
                res.writeHead(400)
                res.end()
                return
            }
            if (!(await middleware(req, res, path, url))) {
                if (handler) {
                    await handler(req, res, {
                        pathname: url.pathname,
                        search: url.search || null,
                        query: parseQuery(url.search.slice(1)),
                        href: req.url,
                        path: req.url,
                        hash: null,
                        auth: null,
                        host: null,
                        hostname: null,
                        port: null,
                        protocol: null,
                        slashes: null
                    })
                } else {
                    res.writeHead(404)
                    res.end()
                }
            }
            log.debug({status: res.statusCode}, 'request completed')
        } catch {
            log.error('request processing failed')
            emit(RequestListenerEvents.ERROR)
            if (res.headersSent) res.destroy()
            else {
                res.writeHead(500)
                res.end()
            }
        } finally {
            emit(RequestListenerEvents.COMPLETED)
        }
    }
}
