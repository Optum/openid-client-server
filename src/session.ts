import {randomUUID} from 'node:crypto'

export type Profile = Record<string, unknown>

export type Tokens = {
    accessToken: string
    refreshToken?: string
    idToken?: string
    expiresAt?: number
    issuer: string
    clientId: string
    subject: string
    claims?: Profile
}

export type Transaction = {
    state: string
    verifier?: string
    nonce?: string
    expiresAt: number
    returnTo: string
}

export type SessionData = {transaction?: Transaction; tokens?: Tokens}
export type Session = SessionData & {
    sessionId: string
    revision: string
    createdAt: number
}

export interface SessionStore {
    get(id: string): Promise<Session | undefined>
    create(data: SessionData): Promise<Session>
    replace(
        previous: Session,
        data: SessionData,
        rotate?: boolean
    ): Promise<Session | undefined>
    destroy(id: string): Promise<void>
    clear(): Promise<void>
}

export class MemorySessionStore implements SessionStore {
    private readonly entries = new Map<
        string,
        {session: Session; deadline: number; timer: NodeJS.Timeout}
    >()

    constructor(
        private readonly capacity = 10000,
        private readonly idleMs = 30 * 60000,
        private readonly absoluteMs = 8 * 3600000
    ) {
        if (
            ![capacity, idleMs, absoluteMs].every(
                n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647
            )
        )
            throw new Error('invalid session limits')
    }

    private remove(id: string): void {
        const entry = this.entries.get(id)
        if (entry) clearTimeout(entry.timer)
        this.entries.delete(id)
    }

    private current(id: string): Session | undefined {
        const entry = this.entries.get(id)
        if (entry && entry.deadline > Date.now()) return entry.session
        this.remove(id)
    }

    private save(session: Session): Session {
        const now = Date.now()
        const deadline = Math.min(
            session.createdAt + this.absoluteMs,
            now + this.idleMs,
            session.tokens
                ? Infinity
                : (session.transaction?.expiresAt ?? now + 60000)
        )
        this.remove(session.sessionId)
        const timer = setTimeout(
            () => this.remove(session.sessionId),
            Math.max(1, deadline - now)
        ).unref()
        this.entries.set(session.sessionId, {
            session: structuredClone(session),
            deadline,
            timer
        })
        return structuredClone(session)
    }

    async clear(): Promise<void> {
        for (const id of this.entries.keys()) this.remove(id)
    }

    async destroy(id: string): Promise<void> {
        this.remove(id)
    }

    async get(id: string): Promise<Session | undefined> {
        const session = this.current(id)
        if (session) return this.save(session)
    }

    async create(data: SessionData): Promise<Session> {
        if (this.entries.size >= this.capacity)
            throw new Error('session capacity reached')
        return this.save({
            ...data,
            sessionId: randomUUID(),
            revision: randomUUID(),
            createdAt: Date.now()
        })
    }

    async replace(
        previous: Session,
        data: SessionData,
        rotate = false
    ): Promise<Session | undefined> {
        const current = this.current(previous.sessionId)
        if (!current || current.revision !== previous.revision) return
        this.remove(current.sessionId)
        return this.save({
            ...data,
            sessionId: rotate ? randomUUID() : current.sessionId,
            createdAt: rotate ? Date.now() : current.createdAt,
            revision: randomUUID()
        })
    }
}
