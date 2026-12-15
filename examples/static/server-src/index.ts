require('dotenv').config()

import {IncomingMessage, ServerResponse} from 'http'
import {clientServer} from '../../../src'

import {resolve} from 'path'
import handle from 'serve-handler'

const port = parseInt(process.env.NEXT_SERVER_PORT ?? '8080', 10)

const serveHandler = async (
    req: IncomingMessage,
    res: ServerResponse
): Promise<void> => {
    await handle(req, res, {
        public: resolve(__dirname, '../../../..', 'public'),
        directoryListing: false,
        headers: [
            {
                source: '**/*.*',
                headers: [
                    {
                        key: 'Cache-Control',
                        value: 'max-age=0'
                    }
                ]
            }
        ]
    })
}

clientServer({
    contentHandler: serveHandler
})
    .then(server =>
        server.listen(port, () => {
            console.log(`> Ready on http://localhost:${port}`)
        })
    )
    .catch(() => {
        console.log('Static content server failed to start')
    })
