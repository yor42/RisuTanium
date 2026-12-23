// @vitest-environment node
/**
 * The real server as a child process receiving SIGTERM, SIGINT and SIGHUP: it
 * releases only a lock that carries its own nonce, and always exits with 128 +
 * signal number (143, 130, 129). POSIX only: on Windows `kill` is TerminateProcess, so no
 * handler runs and the rows could not observe the code. Each row is a new rule
 * proven by a mutant (no release on a signal, a foreign lock released, a handler
 * that does not exit); the base has no handler.
 */
import { createRequire } from 'node:module'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'

const requireCjs = createRequire(import.meta.url)
const { encodeLock } = requireCjs('../../../../server/node/scheduleLease.cjs') as {
    encodeLock(input: { nonce: string, lockBeat: number, refreshMs: number, staleMs: number, pid: number, host: string, startedAt: number }): string
}

let fixture: NodeServerFixture | undefined

afterEach(async () => {
    await fixture?.stop()
    fixture = undefined
}, 30_000)

async function becomeHolder(current: NodeServerFixture): Promise<void> {
    const response = await fetch(`${current.baseUrl}/api/schedule/state`, {
        method: 'PUT',
        headers: { 'risu-auth': await current.authHeader(), 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'change', ifRev: 0, writeId: randomBytes(16).toString('hex'), doc: { a: 1 } }),
    })
    expect(response.status).toBe(200)
}

describe.skipIf(process.platform === 'win32')('T1-10. signals release the lease and always exit', { timeout: 60_000 }, () => {
    test('a holder: SIGTERM exits 143 and the lock is gone', async () => {
        fixture = await startNodeServer()
        await becomeHolder(fixture)
        const lock = join(fixture.saveDir, '__schedule.lock')
        expect(existsSync(lock)).toBe(true)
        await fixture.halt('SIGTERM')
        expect(fixture.exitStatus()).toEqual({ code: 143, signal: null })
        expect(existsSync(lock)).toBe(false)
    })

    test('a holder: SIGINT exits 130 and the lock is gone', async () => {
        fixture = await startNodeServer()
        await becomeHolder(fixture)
        const lock = join(fixture.saveDir, '__schedule.lock')
        await fixture.halt('SIGINT')
        expect(fixture.exitStatus()).toEqual({ code: 130, signal: null })
        expect(existsSync(lock)).toBe(false)
    })

    test('a holder: SIGHUP exits 129 and the lock is gone', async () => {
        fixture = await startNodeServer()
        await becomeHolder(fixture)
        const lock = join(fixture.saveDir, '__schedule.lock')
        await fixture.halt('SIGHUP')
        expect(fixture.exitStatus()).toEqual({ code: 129, signal: null })
        expect(existsSync(lock)).toBe(false)
    })

    test('a foreign lock is kept byte for byte and the exit code is still 143', async () => {
        fixture = await startNodeServer()
        await becomeHolder(fixture)
        const lock = join(fixture.saveDir, '__schedule.lock')
        const foreign = encodeLock({ nonce: randomBytes(16).toString('hex'), lockBeat: 7, refreshMs: 60000, staleMs: 180000, pid: 1, host: 'other-host', startedAt: 1 })
        writeFileSync(lock, foreign)
        await fixture.halt('SIGTERM')
        expect(fixture.exitStatus()).toEqual({ code: 143, signal: null })
        expect(readFileSync(lock, 'utf-8')).toBe(foreign)
    })

    test('an idle server (no lock was ever taken) exits 143', async () => {
        fixture = await startNodeServer()
        await fixture.halt('SIGTERM')
        expect(fixture.exitStatus()).toEqual({ code: 143, signal: null })
        expect(existsSync(join(fixture.saveDir, '__schedule.lock'))).toBe(false)
    })
})
