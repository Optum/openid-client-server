import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import type {Session, SessionData, SessionStore} from '../../src/session'

export class SqliteStore implements SessionStore {
    private db = new DatabaseSync(':memory:')

    constructor() {
        this.db.exec(
            'CREATE TABLE sessions (id TEXT PRIMARY KEY, revision TEXT, data TEXT, deadline INTEGER)'
        )
    }

    async get(id: string): Promise<Session | undefined> {
        const row = this.db
            .prepare('SELECT data FROM sessions WHERE id = ? AND deadline > ?')
            .get(id, Date.now())
        if (row) return JSON.parse(String(row.data))
    }

    async create(data: SessionData): Promise<Session> {
        const session = {
            ...data,
            sessionId: randomUUID(),
            revision: randomUUID(),
            createdAt: Date.now()
        }
        this.db
            .prepare('INSERT INTO sessions VALUES (?,?,?,?)')
            .run(
                session.sessionId,
                session.revision,
                JSON.stringify(session),
                session.createdAt + 300000
            )
        return session
    }

    async replace(
        previous: Session,
        data: SessionData,
        rotate = false
    ): Promise<Session | undefined> {
        const session = {
            ...data,
            sessionId: rotate ? randomUUID() : previous.sessionId,
            revision: randomUUID(),
            createdAt: rotate ? Date.now() : previous.createdAt
        }
        const result = this.db
            .prepare(
                'UPDATE sessions SET id=?,revision=?,data=?,deadline=? WHERE id=? AND revision=? AND deadline>?'
            )
            .run(
                session.sessionId,
                session.revision,
                JSON.stringify(session),
                session.createdAt + 300000,
                previous.sessionId,
                previous.revision,
                Date.now()
            )
        if (result.changes) return session
    }

    async destroy(id: string) {
        this.db.prepare('DELETE FROM sessions WHERE id=?').run(id)
    }
    async clear() {
        this.db.exec('DELETE FROM sessions')
    }
    close() {
        this.db.close()
    }
}
