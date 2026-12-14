import test from 'ava'
import {get} from 'node:http'
import {once} from 'node:events'
import {
    createRequestListener,
    MemorySessionStore,
    RequestListenerEventEmitter,
    RequestListenerEvents
} from '../src'
import {testOptions} from './helpers/test-options'
import {listen} from './helpers/http'

test('listener validates paths before delegation, preserves query arrays and completes failures', async t => {
    const options = structuredClone(testOptions)
    options.clientServerOptions.enableOauth2 = true
    options.clientServerOptions.emitEvents = true
    const store = new MemorySessionStore()
    const app = await listen(
        await createRequestListener(options, store, async (_, res, parsed) => {
            if (parsed?.pathname === '/failure') throw new Error('fixture')
            res.end(JSON.stringify(parsed?.query))
        })
    )
    t.teardown(app.close)
    t.deepEqual(await (await fetch(app.url + '/ok?name=a&name=b')).json(), {
        name: ['a', 'b']
    })
    for (const path of [
        '/bad%',
        '/docs//index',
        '/docs/../index',
        '/docs%2Findex'
    ]) {
        const [response] = await once(
            get(app.url + '/placeholder', {path}),
            'response'
        )
        response.resume()
        t.is(response.statusCode, 400)
    }
    const events: string[] = []
    for (const event of Object.values(RequestListenerEvents)) {
        RequestListenerEventEmitter.once(event, () => events.push(event))
    }
    t.is((await fetch(app.url + '/failure')).status, 500)
    t.deepEqual(events, ['started', 'error', 'completed'])
    t.is((await fetch(app.url + '/failure')).status, 500)
    const empty = await listen(await createRequestListener(options, store))
    t.teardown(empty.close)
    t.is((await fetch(empty.url + '/unhandled')).status, 404)
})
