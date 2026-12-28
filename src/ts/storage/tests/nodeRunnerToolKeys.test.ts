// @vitest-environment node
/**
 * T3b-29 the runner's tool-key allow list on the real `server/node/server.cjs`: the paired runner key may write and remove
 * (single, checked and `$$` batch forms) only `consent/tool-audit.json` and names under `consent/folder-undo/`; every other
 * name, a batch with one other name, and every other route (upload, touch, export) stay refused 403 `runner-read-only`.
 * The viewer key is unchanged. New rule: at the pre-change base the runner's family write is refused.
 */
import { readdir } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { hexOfKey, startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair, type TestKeyPair } from './nodeScheduleKeys'

const REFUSAL = { error: 'The schedule runner may not write storage.', code: 'runner-read-only' }
const OCTET = { 'content-type': 'application/octet-stream' }
const CHECKED = { 'check-only-count': '0', 'own-condition-count': '0' }
const CHECKED_REMOVE = { ...CHECKED, 'retire-count': '0' }
const UPLOAD_ID = 'a'.repeat(32)

const FAMILY_KEYS = ['consent/tool-audit.json', 'consent/folder-undo/index.json', 'consent/folder-undo/blobs/0123']
const OTHER_KEYS = ['consent/tool-audit.json.bak', 'consent/folder-undo', 'consent/folder-undo/', 'consent/folder-undox/a', 'consent/other.json', 'consent/runner-plugins.json', 'assets/a.bin', 'database/database.bin', 'consent\\folder-undo\\a']

let fx: NodeServerFixture
let runner: TestKeyPair

beforeAll(async () => {
    fx = await startNodeServer({ env: FAST_RUNNER_POLL })
    runner = await createKeyPair()
    await loginAndPair(fx.baseUrl, fx.saveDir, runner)
}, 60_000)

afterAll(async () => {
    await fx?.stop()
}, 30_000)

type Who = 'runner' | 'viewer'

async function send(who: Who, method: 'GET' | 'POST', path: string, headers: Record<string, string>, body?: Uint8Array): Promise<{ status: number, json: unknown }> {
    const response = await fetch(`${fx.baseUrl}${path}`, {
        method,
        headers: { ...headers, 'risu-auth': who === 'runner' ? await runner.token() : await fx.authHeader() },
        body: body as Uint8Array<ArrayBuffer> | undefined,
    })
    const text = await response.text()
    let json: unknown = null
    try {
        json = JSON.parse(text)
    } catch {
        json = null
    }
    return { status: response.status, json }
}

const write = (who: Who, key: string, checked = false) => send(who, 'POST', checked ? '/api/write-checked' : '/api/write', { ...OCTET, 'file-path': hexOfKey(key), ...(checked ? CHECKED : {}) }, new Uint8Array([1, 2, 3]))
const remove = (who: Who, hexNames: string, checked = false) => send(who, 'GET', checked ? '/api/remove-checked' : '/api/remove', { 'file-path': hexNames, ...(checked ? CHECKED_REMOVE : {}) })
const present = async () => new Set((await readdir(fx.saveDir)).filter((name) => !name.startsWith('__')))

describe('T3b-29 the runner key and the tool-key allow list', () => {
    test.each(FAMILY_KEYS)('write of %s by the runner lands, in both write routes', async (key) => {
        for (const checked of [false, true]) {
            const answer = await write('runner', key, checked)
            expect(answer.status, `${key} checked=${checked}`).toBe(200)
            expect(await present(), key).toContain(hexOfKey(key))
            expect((await remove('viewer', hexOfKey(key))).status).toBe(200)
        }
    }, 30_000)

    test.each(FAMILY_KEYS)('remove of %s by the runner works, in both remove routes', async (key) => {
        for (const checked of [false, true]) {
            expect((await write('viewer', key)).status).toBe(200)
            const answer = await remove('runner', hexOfKey(key), checked)
            expect(answer.status, `${key} checked=${checked}`).toBe(200)
            expect(await present(), key).not.toContain(hexOfKey(key))
        }
    }, 30_000)

    test.each(OTHER_KEYS)('write and remove of %s by the runner are refused and change nothing', async (key) => {
        const before = await present()
        for (const answer of [await write('runner', key), await write('runner', key, true), await remove('runner', hexOfKey(key)), await remove('runner', hexOfKey(key), true)]) {
            expect(answer.status, key).toBe(403)
            expect(answer.json, key).toEqual(REFUSAL)
        }
        expect(await present()).toEqual(before)
    }, 30_000)

    test('a batch remove of only family names passes; one other name refuses the whole batch and deletes nothing, in either position', async () => {
        const [a, b] = FAMILY_KEYS
        for (const key of [a, b, 'consent/other.json']) {
            expect((await write('viewer', key)).status).toBe(200)
        }
        const all = await remove('runner', `${hexOfKey(a)}$$${hexOfKey(b)}`)
        expect(all.status).toBe(200)
        expect(await present()).not.toContain(hexOfKey(a))
        expect((await write('viewer', a)).status).toBe(200)
        expect((await write('viewer', b)).status).toBe(200)

        for (const names of [`${hexOfKey(a)}$$${hexOfKey('consent/other.json')}`, `${hexOfKey('consent/other.json')}$$${hexOfKey(a)}`]) {
            const mixed = await remove('runner', names)
            expect(mixed.status, names).toBe(403)
            expect(mixed.json).toEqual(REFUSAL)
            const kept = await present()
            expect(kept).toContain(hexOfKey(a))
            expect(kept).toContain(hexOfKey('consent/other.json'))
        }
        for (const key of [a, b, 'consent/other.json']) {
            await remove('viewer', hexOfKey(key))
        }
    }, 60_000)

    test('upload and touch stay refused for a family name', async () => {
        const name = hexOfKey('consent/folder-undo/blobs/up')
        const probes: Array<[string, 'GET' | 'POST', string, Record<string, string>, Uint8Array | undefined]> = [
            ['upload begin', 'POST', '/api/upload/begin', {}, undefined],
            ['upload append', 'POST', '/api/upload/append', { ...OCTET, 'upload-id': UPLOAD_ID, 'upload-offset': '0' }, new Uint8Array([1])],
            ['upload commit', 'POST', '/api/upload/commit', { 'upload-id': UPLOAD_ID, 'file-path': hexOfKey('assets/backstop-asset.bin'), 'upload-size': '1' }, undefined],
            ['upload abort', 'POST', '/api/upload/abort', { 'upload-id': UPLOAD_ID }, undefined],
            ['touch', 'POST', '/api/touch', { 'file-path': hexOfKey('assets/backstop-asset.bin') }, undefined],
            ['export begin', 'POST', '/api/export/begin', { 'content-type': 'application/json' }, new TextEncoder().encode('{}')],
            ['export finalize', 'POST', '/api/export/finalize', { 'export-id': UPLOAD_ID }, undefined],
        ]
        for (const [label, method, path, headers, body] of probes) {
            const answer = await send('runner', method, path, headers, body)
            expect(answer.status, label).toBe(403)
            expect(answer.json, label).toEqual(REFUSAL)
        }
        // Upload commit and touch take only route-served (assets/) names, so a family name is a bad request before the runner guard
        // is reached: exactly 400, never a success and never an allowed write.
        for (const key of ['consent/tool-audit.json', 'consent/folder-undo/x']) {
            const commit = await send('runner', 'POST', '/api/upload/commit', { 'upload-id': UPLOAD_ID, 'file-path': hexOfKey(key), 'upload-size': '1' })
            expect(commit.status, key).toBe(400)
            expect((await send('runner', 'POST', '/api/touch', { 'file-path': hexOfKey(key) })).status, key).toBe(400)
        }
    }, 30_000)

    test('the viewer key writes and removes any name as before', async () => {
        for (const key of ['consent/other.json', 'assets/a.bin']) {
            expect((await write('viewer', key)).status).toBe(200)
            expect((await remove('viewer', hexOfKey(key))).status).toBe(200)
        }
    }, 30_000)
})
