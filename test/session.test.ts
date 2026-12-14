import test from 'ava'
import {MemorySessionStore} from '../src/session'

test('stale snapshots cannot replace or resurrect sessions', async t => {
    const store = new MemorySessionStore()
    const original = await store.create({})
    const [first, second] = await Promise.all([
        store.replace(original, {}),
        store.replace(original, {})
    ])
    t.truthy(first)
    t.is(second, undefined)
    const rotated = await store.replace(first!, {}, true)
    t.not(rotated?.sessionId, original.sessionId)
    t.is(await store.get(original.sessionId), undefined)
    await store.destroy(rotated!.sessionId)
    t.is(await store.replace(rotated!, {}), undefined)
})

test('capacity is released by transaction, idle and absolute deadlines', async t => {
    const store = new MemorySessionStore(1, 100, 500)
    await store.create({
        transaction: {
            state: 'fixture',
            returnTo: '/',
            expiresAt: Date.now() + 15
        }
    })
    await t.throwsAsync(store.create({}))
    await new Promise(resolve => setTimeout(resolve, 30))
    const pending = await store.create({})
    await new Promise(resolve => setTimeout(resolve, 150))
    t.is(await store.get(pending.sessionId), undefined)
    const short = new MemorySessionStore(1, 1000, 30)
    const session = await short.create({})
    await short.get(session.sessionId)
    await new Promise(resolve => setTimeout(resolve, 50))
    t.is(await short.get(session.sessionId), undefined)
    t.truthy(await short.create({}))
})
