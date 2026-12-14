import {once} from 'node:events'
import {createServer, type RequestListener} from 'node:http'
import type {AddressInfo} from 'node:net'

export async function listen(listener: RequestListener) {
    const server = createServer(listener)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    return {
        url: 'http://127.0.0.1:' + (server.address() as AddressInfo).port,
        close() {
            server.closeAllConnections()
            server.close()
        }
    }
}

export function cookies(response: Response) {
    return response.headers
        .getSetCookie()
        .map(cookie => cookie.split(';')[0])
        .join('; ')
}
