import type {Client, TokenSet} from 'openid-client'
import type {SessionStore} from '../session'

const pending = new WeakMap<SessionStore, Map<string, Promise<TokenSet>>>()

export const refreshSession = (
    store: SessionStore,
    sessionId: string,
    client: Client,
    previous: TokenSet
): Promise<TokenSet> => {
    const requests = pending.get(store) ?? new Map<string, Promise<TokenSet>>()
    pending.set(store, requests)
    const active = requests.get(sessionId)
    if (active) return active

    const refresh = async () => {
        const tokenSet = await client.refresh(previous)
        const current = await store.get(sessionId)
        if (
            !current?.tokenSet ||
            current.tokenSet.refresh_token !== previous.refresh_token
        ) {
            throw new Error('Session changed during refresh')
        }
        tokenSet.refresh_token ??= previous.refresh_token
        await store.set(sessionId, {tokenSet, userInfo: null})
        return tokenSet
    }
    const request = refresh().finally(() => requests.delete(sessionId))
    requests.set(sessionId, request)
    return request
}
