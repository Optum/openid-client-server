import type {IncomingMessage, ServerResponse} from 'http'
import Cookies from 'cookies'
import type {SessionOptions} from './options'

export const sessionCookie = (
    req: IncomingMessage,
    res: ServerResponse,
    options: SessionOptions,
    secure?: boolean
) => {
    const {sessionKeys, sessionName, sameSite} = options
    const jar = new Cookies(req, res, {keys: sessionKeys, secure})
    return {
        read: () => jar.get(sessionName, {signed: true}),
        write: (id: string | null) =>
            jar.set(sessionName, id, {
                sameSite,
                httpOnly: true,
                path: '/',
                signed: true,
                overwrite: true
            })
    }
}
