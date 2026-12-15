import type {TokenSet, UserinfoResponse} from 'openid-client'

import type {Json} from './json'

export type Profile = Record<string, any>

export type SessionMemCache = Record<string, unknown | any> &
    Map<string, Session>

export type Session = {
    sessionId: string
    createdAt: number
    csrfString: string | null | undefined
    nonce?: string | null
    codeVerifier: string | null | undefined
    tokenSet: TokenSet | null | undefined
    userInfo: UserinfoResponse | null | undefined
    sessionState: string | null | undefined
    fromUrl: string | null | undefined
    securedPathFromUrl: string | null | undefined
} & Json

export type SessionStore = {
    clear(): Promise<void>
    destroy(sessionId: string): Promise<void>
    get(sessionId: string): Promise<Session | undefined>
    getByPair(key: string, value: string): Promise<Session | undefined>
    set(sessionId: string, sessionPatch: Json): Promise<void>
}

export class MemorySessionStore implements SessionStore {
    cache: SessionMemCache
    private nextSweep = 0

    constructor() {
        this.cache = new Map<string, Session>()
    }

    async clear(): Promise<void> {
        this.cache.clear()
    }

    async destroy(sessionId: string): Promise<void> {
        this.cache.delete(sessionId)
    }

    async getByPair(key: string, value: string): Promise<Session | undefined> {
        for (const entry of this.cache.entries()) {
            const session = entry[1]
            if (session[key] === value) {
                return session
            }
        }
    }

    async get(sessionId: string): Promise<Session | undefined> {
        return this.cache.get(sessionId)
    }

    async set(sessionId: string, sessionPatch: Json): Promise<void> {
        const now = Date.now()
        if (now >= this.nextSweep) {
            this.nextSweep = now + 60000
            for (const [id, entry] of this.cache) {
                if (!entry.tokenSet && now - entry.createdAt > 30 * 60000)
                    this.cache.delete(id)
            }
        }
        let session = await this.get(sessionId)

        if (!session) {
            session = {
                sessionId,
                createdAt: Date.now(),
                csrfString: null,
                codeVerifier: null,
                tokenSet: null,
                userInfo: null,
                sessionState: null,
                fromUrl: null,
                securedPathFromUrl: null
            }
        }

        session = Object.assign(session, sessionPatch)

        this.cache.set(sessionId, session)
    }
}
