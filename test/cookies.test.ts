import test from 'ava'
import {sessionCookie} from '../src/cookies'
import {testOptions} from './helpers/test-options'
import {cookies, listen} from './helpers/http'

test('session cookie is signed, HttpOnly, scoped and removable', async t => {
    const app = await listen((req, res) => {
        const cookie = sessionCookie(req, res, testOptions.sessionOptions)
        if (req.url === '/write') cookie.write('fixture-id')
        if (req.url === '/clear') cookie.write(null)
        res.end(cookie.read() ?? '')
    })
    t.teardown(app.close)
    const response = await fetch(app.url + '/write')
    t.regex(response.headers.get('set-cookie')!, /httponly/i)
    t.regex(response.headers.get('set-cookie')!, /samesite=strict/i)
    const cookie = cookies(response)
    t.is(await (await fetch(app.url, {headers: {cookie}})).text(), 'fixture-id')
    t.is(
        await (
            await fetch(app.url, {headers: {cookie: 'sid=fixture-id'}})
        ).text(),
        ''
    )
    t.regex(
        (await fetch(app.url + '/clear', {headers: {cookie}})).headers.get(
            'set-cookie'
        )!,
        /expires=/i
    )
})
