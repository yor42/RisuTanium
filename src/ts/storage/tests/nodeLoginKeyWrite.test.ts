// @vitest-environment node
/**
 * R-LOGIN, a regression reproducer: a login whose known-keys write fails must not
 * leave the key registered. At the base the key is pushed into memory before the
 * write, so after the failed login a token for that key still authenticates until
 * the server restarts. Real server, real save directory; the failure is a
 * directory in place of `__known_public_key_hashes.json`.
 */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { authedFetch, createKeyPair, loginWithKey } from './nodeScheduleKeys'

let fixture: NodeServerFixture | undefined

afterEach(async () => {
    await fixture?.stop()
    fixture = undefined
}, 60_000)

describe('R-LOGIN a failed login write leaves the key unregistered', () => {
    test('R-LOGIN. 500 on the failed write, then 400 Unknown Public Key for that key, and the fixture key still works once the file is back', async () => {
        fixture = await startNodeServer()
        const keysPath = join(fixture.saveDir, '__known_public_key_hashes.json')
        const original = await readFile(keysPath, 'utf-8')
        await rm(keysPath)
        await mkdir(keysPath)

        const stranger = await createKeyPair()
        const login = await loginWithKey(fixture.baseUrl, stranger)
        expect(login.status).toBe(500)
        expect(await login.json()).toEqual({ error: 'Internal Server Error' })

        const refused = await authedFetch(fixture.baseUrl, stranger, 'GET', '/api/caps')
        expect(refused.status).toBe(400)
        expect(await refused.json()).toEqual({ error: 'Unknown Public Key' })

        await rm(keysPath, { recursive: true })
        await writeFile(keysPath, original)
        const kept = await fetch(`${fixture.baseUrl}/api/caps`, { headers: { 'risu-auth': await fixture.authHeader() } })
        expect(kept.status).toBe(200)
        expect((await readdir(fixture.saveDir)).filter((name) => name.startsWith('__known_public_key_hashes.json.tmp-'))).toEqual([])
    }, 30_000)

    test('a login that succeeds registers the key and the file lists it', async () => {
        fixture = await startNodeServer()
        const second = await createKeyPair()
        expect((await loginWithKey(fixture.baseUrl, second)).status).toBe(200)
        expect((await authedFetch(fixture.baseUrl, second, 'GET', '/api/caps')).status).toBe(200)
        const stored = JSON.parse(await readFile(join(fixture.saveDir, '__known_public_key_hashes.json'), 'utf-8')) as string[]
        expect(stored).toContain(second.keyHash)
    }, 30_000)
})
