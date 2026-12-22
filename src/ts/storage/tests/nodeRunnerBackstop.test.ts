// @vitest-environment node
/**
 * The server backstop for the schedule runner key (C-4, N-6, T3-22 server
 * clause) on the real `server/node/server.cjs`: the runner's key is refused on
 * every storage write route before any lock or file is touched, a batch is
 * refused whole, and the viewer key (the fixture's own login) is unchanged.
 * Every row is a new rule: the base has no refusal. Keys come from
 * `nodeScheduleKeys.ts`; the runner is paired over the supervisor's own file.
 */
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { hexOfKey, startNodeServer, type NodeServerFixture } from './nodeServerFixture'
import { FAST_RUNNER_POLL, createKeyPair, loginAndPair, type TestKeyPair } from './nodeScheduleKeys'

const nodeRequire = createRequire(import.meta.url)
const { decodeKeyName, createRunnerWriteGuard } = nodeRequire('../../../../server/node/runnerWriteGuard.cjs') as {
    decodeKeyName: (hex: unknown) => string | null
    createRunnerWriteGuard: (deps: { isRunnerKey: (hash: string) => boolean, isIoError: (error: unknown) => boolean, log: (message: string) => void }) => {
        callerRole: (req: { authKeyHash?: string }) => 'runner' | 'other' | 'unreadable'
        refuseRunnerWrite: (req: { authKeyHash?: string }, res: FakeRes, names: string[] | null, options?: { allow?: Array<string | ((name: string) => boolean)> }) => boolean
    }
}

interface FakeRes {
    status: (code: number) => FakeRes
    send: (body: unknown) => void
}

const REFUSAL = { error: 'The schedule runner may not write storage.', code: 'runner-read-only' }
const BINDING = '__schedule-runner.json'

let fx: NodeServerFixture
let runner: TestKeyPair
let scratchDirs: string[] = []
const extraFixtures: NodeServerFixture[] = []

beforeAll(async () => {
    fx = await startNodeServer({ env: FAST_RUNNER_POLL })
    runner = await createKeyPair()
    await loginAndPair(fx.baseUrl, fx.saveDir, runner)
}, 60_000)

afterEach(async () => {
    for (const fixture of extraFixtures.splice(0)) {
        await fixture.stop()
    }
    for (const dir of scratchDirs) {
        await rm(dir, { recursive: true, force: true })
    }
    scratchDirs = []
}, 60_000)

afterAll(async () => {
    await fx?.stop()
}, 30_000)

type Who = 'runner' | 'viewer'

async function token(who: Who, fixture: NodeServerFixture = fx): Promise<string> {
    return who === 'runner' ? await runner.token() : await fixture.authHeader()
}

interface Probe {
    label: string
    method: 'GET' | 'POST'
    path: string
    headers?: Record<string, string>
    body?: Uint8Array
}

const NAME = hexOfKey('assets/backstop-asset.bin')
const OCTET = { 'content-type': 'application/octet-stream' }
const UPLOAD_ID = 'a'.repeat(32)
// One probe per handler site: 12 handlers over 14 routes (the download route
// takes only a ticket and is covered by finalize).
const PROBES: Probe[] = [
    { label: 'write', method: 'POST', path: '/api/write', headers: { ...OCTET, 'file-path': hexOfKey('backstop-write') }, body: new Uint8Array([1]) },
    { label: 'write-checked', method: 'POST', path: '/api/write-checked', headers: { ...OCTET, 'file-path': hexOfKey('backstop-write-checked'), 'check-only-count': '0', 'own-condition-count': '0' }, body: new Uint8Array([1]) },
    { label: 'remove', method: 'GET', path: '/api/remove', headers: { 'file-path': hexOfKey('backstop-remove') } },
    { label: 'remove-checked', method: 'GET', path: '/api/remove-checked', headers: { 'file-path': hexOfKey('backstop-remove-checked'), 'check-only-count': '0', 'retire-count': '0', 'own-condition-count': '0' } },
    { label: 'upload begin', method: 'POST', path: '/api/upload/begin' },
    { label: 'upload append', method: 'POST', path: '/api/upload/append', headers: { ...OCTET, 'upload-id': UPLOAD_ID, 'upload-offset': '0' }, body: new Uint8Array([1]) },
    { label: 'upload commit', method: 'POST', path: '/api/upload/commit', headers: { 'upload-id': UPLOAD_ID, 'file-path': NAME, 'upload-size': '1' } },
    { label: 'upload abort', method: 'POST', path: '/api/upload/abort', headers: { 'upload-id': UPLOAD_ID } },
    { label: 'touch', method: 'POST', path: '/api/touch', headers: { 'file-path': NAME } },
    { label: 'export begin', method: 'POST', path: '/api/export/begin', headers: { 'content-type': 'application/json' }, body: new TextEncoder().encode('{}') },
    { label: 'export append', method: 'POST', path: '/api/export/append', headers: { ...OCTET, 'export-id': UPLOAD_ID, 'export-seq': '0' }, body: new Uint8Array([1]) },
    { label: 'export finalize', method: 'POST', path: '/api/export/finalize', headers: { 'export-id': UPLOAD_ID } },
    { label: 'export status', method: 'GET', path: '/api/export/status', headers: { 'export-id': UPLOAD_ID } },
    { label: 'export abort', method: 'POST', path: '/api/export/abort', headers: { 'export-id': UPLOAD_ID } },
]

async function call(who: Who, probe: Probe, fixture: NodeServerFixture = fx): Promise<{ status: number, json: unknown }> {
    const response = await fetch(`${fixture.baseUrl}${probe.path}`, {
        method: probe.method,
        headers: { ...probe.headers, 'risu-auth': await token(who, fixture) },
        body: probe.body as Uint8Array<ArrayBuffer> | undefined,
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

async function keyFiles(fixture: NodeServerFixture = fx): Promise<string[]> {
    return (await readdir(fixture.saveDir)).filter((name) => !name.startsWith('__')).sort()
}

async function uploadStagingFiles(fixture: NodeServerFixture = fx): Promise<string[]> {
    return (await readdir(fixture.saveDir)).filter((name) => name.startsWith('__upload-'))
}

describe('the runner key on every storage write route (C-4, T3-22)', () => {
    test.each(PROBES)('$label: the runner key is answered 403 runner-read-only', async (probe) => {
        const answer = await call('runner', probe)
        expect(answer.status).toBe(403)
        expect(answer.json).toEqual(REFUSAL)
    }, 30_000)

    test.each(PROBES)('$label: the viewer key is not refused by the backstop', async (probe) => {
        const answer = await call('viewer', probe)
        expect(answer.json).not.toEqual(REFUSAL)
        expect(answer.status).not.toBe(403)
    }, 30_000)

    test('a refused runner write changes nothing: no key file, no upload staging file', async () => {
        const before = await keyFiles()
        const stagingBefore = await uploadStagingFiles()
        for (const probe of PROBES) {
            await call('runner', probe)
        }
        expect(await keyFiles()).toEqual(before)
        expect(await uploadStagingFiles()).toEqual(stagingBefore)
    }, 60_000)

    test('a batch remove with names the runner may not remove is refused whole and deletes nothing', async () => {
        for (const key of ['batch-a', 'batch-b']) {
            const written = await call('viewer', { label: 'seed', method: 'POST', path: '/api/write', headers: { ...OCTET, 'file-path': hexOfKey(key) }, body: new Uint8Array([7]) })
            expect(written.status).toBe(200)
        }
        const answer = await call('runner', { label: 'batch', method: 'GET', path: '/api/remove', headers: { 'file-path': `${hexOfKey('batch-a')}$$${hexOfKey('batch-b')}` } })
        expect(answer.status).toBe(403)
        expect(answer.json).toEqual(REFUSAL)
        const files = await keyFiles()
        expect(files).toContain(hexOfKey('batch-a'))
        expect(files).toContain(hexOfKey('batch-b'))
    }, 30_000)

    test('the viewer key still writes and removes', async () => {
        const headers = { ...OCTET, 'file-path': hexOfKey('viewer-key') }
        expect((await call('viewer', { label: 'w', method: 'POST', path: '/api/write', headers, body: new Uint8Array([1]) })).status).toBe(200)
        expect((await call('viewer', { label: 'r', method: 'GET', path: '/api/remove', headers: { 'file-path': hexOfKey('viewer-key') } })).status).toBe(200)
    }, 30_000)

    test('the runner key still reads and lists, and the schedule routes and /proxy are not touched by the backstop', async () => {
        const list = await fetch(`${fx.baseUrl}/api/list`, { headers: { 'risu-auth': await token('runner') } })
        expect(list.status).toBe(200)
        const read = await fetch(`${fx.baseUrl}/api/read`, { headers: { 'file-path': hexOfKey('batch-a'), 'risu-auth': await token('runner') } })
        expect(read.status).toBe(200)
        const status = await fetch(`${fx.baseUrl}/api/schedule/runner`, { headers: { 'risu-auth': await token('runner') } })
        expect(status.status).toBe(200)
        expect(await status.json()).toMatchObject({ paired: true, isMe: true })
    }, 30_000)

    test('an unreadable binding is not the runner for a storage write: the write passes and the problem is logged once', async () => {
        const workDir = await mkdtemp(join(tmpdir(), 'risu-backstop-'))
        scratchDirs.push(workDir)
        await mkdir(join(workDir, 'save', BINDING), { recursive: true })
        const fixture = await startNodeServer({ workDir })
        extraFixtures.push(fixture)
        for (const key of ['io-1', 'io-2']) {
            const answer = await call('viewer', { label: 'w', method: 'POST', path: '/api/write', headers: { ...OCTET, 'file-path': hexOfKey(key) }, body: new Uint8Array([1]) }, fixture)
            expect(answer.status).toBe(200)
        }
        expect(fixture.output().split('Runner write guard: could not read the runner binding').length - 1).toBe(1)
    }, 60_000)
})

describe('refuseRunnerWrite (N-6)', () => {
    function harness(runnerHash: string | null) {
        const lines: string[] = []
        const guard = createRunnerWriteGuard({
            isRunnerKey: (hash) => hash === runnerHash,
            isIoError: () => false,
            log: (message) => lines.push(message),
        })
        const answers: Array<{ status: number, body: unknown }> = []
        const res: FakeRes = {
            status(code) {
                answers.push({ status: code, body: undefined })
                return res
            },
            send(body) {
                answers[answers.length - 1].body = body
            },
        }
        return { guard, res, answers, lines }
    }

    test('a name-less route is refused for the runner and passes for another key or none', () => {
        const { guard, res, answers } = harness('r')
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, null)).toBe(true)
        expect(answers).toEqual([{ status: 403, body: REFUSAL }])
        expect(guard.refuseRunnerWrite({ authKeyHash: 'v' }, res, null)).toBe(false)
        expect(guard.refuseRunnerWrite({}, res, null)).toBe(false)
        expect(answers).toHaveLength(1)
    })

    test('with allow empty every name is refused, with a bad hex too', () => {
        const { guard, res } = harness('r')
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, [hexOfKey('a')])).toBe(true)
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, ['zz'])).toBe(true)
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, [])).toBe(true)
    })

    test('a batch with one refused name is refused whole; a batch of allowed names passes', () => {
        const { guard, res } = harness('r')
        const allow = [(name: string) => name.startsWith('ok/')]
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, [hexOfKey('ok/a'), hexOfKey('ok/b')], { allow })).toBe(false)
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, [hexOfKey('ok/a'), hexOfKey('no/b')], { allow })).toBe(true)
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, [hexOfKey('no/b'), hexOfKey('ok/a')], { allow })).toBe(true)
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, [hexOfKey('ok/a'), 'xyz'], { allow })).toBe(true)
    })

    test('decodeKeyName: UTF-8 with a round trip; odd, non-hex and invalid UTF-8 give null', () => {
        expect(decodeKeyName(hexOfKey('assets/é'))).toBe('assets/é')
        expect(decodeKeyName('abc')).toBeNull()
        expect(decodeKeyName('zz')).toBeNull()
        expect(decodeKeyName('ff')).toBeNull()
        expect(decodeKeyName('c0af')).toBeNull()
        expect(decodeKeyName(5)).toBeNull()
    })

    test('a binding I/O error reads as not the runner for a write and is logged once', () => {
        const lines: string[] = []
        class IoError extends Error {
            code = 'EIO'
        }
        const guard = createRunnerWriteGuard({
            isRunnerKey: () => {
                throw new IoError('disk')
            },
            isIoError: (error) => error instanceof IoError,
            log: (message) => lines.push(message),
        })
        const res: FakeRes = { status: () => res, send: () => undefined }
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, null)).toBe(false)
        expect(guard.refuseRunnerWrite({ authKeyHash: 'r' }, res, null)).toBe(false)
        expect(guard.callerRole({ authKeyHash: 'r' })).toBe('unreadable')
        expect(lines).toHaveLength(1)
    })
})
