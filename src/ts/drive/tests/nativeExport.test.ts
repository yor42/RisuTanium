// @vitest-environment happy-dom

/**
 * Unit cases of the page side of the native `.bin` export (`src/ts/drive/nativeExport.ts`), all compatibility guards of the
 * new contract in `Agents/stages/1131/PLAN.md` (r3): the parsing of every command reply, `NativeExportWriter` over the
 * real chunked writer and the desktop transport fake (T16), and the boot follow of a job a previous page left (T6) with
 * the asset sweep's stop flag (T7). The commands are answered by a script of this file; a scripted reply is not evidence
 * about the Rust side, which `src-tauri` tests cover.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'

//#region module mocks

const box = vi.hoisted(() => ({
    isTauri: true,
    os: 'windows',
    /** Answers a non-chunk command; a thrown value rejects the invoke. */
    script: null as null | ((command: string, args: Record<string, unknown> | undefined) => unknown),
    /** Replaces the answer of a chunk write whose key matches (a staging failure). */
    chunkFailure: null as null | ((key: string) => boolean),
    /** Every command name the page invoked, in order. */
    calls: [] as { command: string, args: Record<string, unknown> | undefined }[],
}))
const fakeFs = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriFsFake')).createFakeTauriFs({ strict: true }))
const desktop = await vi.hoisted(async () => (await import('src/ts/storage/tests/tauriDesktopFake')).createDesktopInvoke(fakeFs))

vi.mock('src/ts/platform', () => ({
    get isTauri() { return box.isTauri },
    isNodeServer: false,
    isIOS: () => false,
}))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/ts/stores.svelte', () => ({
    alertStore: writable({ type: 'none', msg: '' }),
    DBState: { db: {} },
    selIdState: { selId: -1 },
}))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => box.os }))
vi.mock('@tauri-apps/plugin-fs', () => ({ ...fakeFs.module }))
vi.mock('src/ts/alert', () => ({
    alertClear: vi.fn(),
    alertError: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertNormalWait: vi.fn(async () => { }),
    alertWait: vi.fn(),
    waitUnreadNotice: vi.fn(async () => { }),
}))
vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: (path: string) => path,
    invoke: async (command: string, args?: unknown, options?: unknown) => {
        box.calls.push({ command, args: args as Record<string, unknown> | undefined })
        if (command.startsWith('native_export_')) {
            if (box.script === null) {
                throw `Command ${command} not found`
            }
            return box.script(command, args as Record<string, unknown> | undefined)
        }
        if (box.chunkFailure !== null && command === 'write_chunk_raw') {
            const headers = (options as { headers?: Record<string, string> } | undefined)?.headers ?? {}
            if (box.chunkFailure(decodeURIComponent(headers['x-risu-key'] ?? ''))) {
                return { k: 'error', message: 'No space left on device (os error 28)' }
            }
        }
        return await desktop.invoke(command, args, options as { headers?: Record<string, string> })
    },
}))

//#endregion

import { language } from 'src/lang'
import { resetTaskHostForTests, setTaskClockForTests, taskHostView } from 'src/ts/alertTask.svelte'
import { beginBusy, busyKinds, resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { CHUNK_MAX, resetByteTransportForTests } from 'src/ts/storage/tauriByteTransport'
import {
    EXPORT_PIECE_BYTES,
    NATIVE_EXPORT_KEYS_PER_CALL,
    NATIVE_EXPORT_KEY_TEXT_PER_CALL,
    NativeExportError,
    NativeExportFileTarget,
    NativeExportRejected,
    NativeExportWriter,
    NativeStagingError,
    exportDatabaseStagingKey,
    exportPieceStagingKey,
    followNativeExport,
    nativeBackupCard,
    nativeExportAbort,
    nativeExportAtBoot,
    nativeExportBoot,
    nativeExportClose,
    nativeExportEligible,
    nativeExportJobActive,
    nativeExportKeys,
    nativeExportOpenPath,
    nativeExportOpenUri,
    parseNativeExportKnob,
    readNativeExportKnob,
    nativeExportSeal,
    nativeExportStart,
    nativeExportStatus,
    nativeExportTake,
    outcomeOfNativeFile,
    pageExportKeys,
    pollNativeExport,
    setNativeExportJob,
    overrideNativeExportPollSleepForTests,
} from 'src/ts/drive/nativeExport'

const MIB = 1024 * 1024
const TOKEN = 'abc0000000000001'

beforeEach(() => {
    box.isTauri = true
    box.os = 'windows'
    box.script = null
    box.chunkFailure = null
    box.calls.length = 0
    fakeFs.reset()
    desktop.reset()
    resetByteTransportForTests()
    resetTaskHostForTests()
    resetBusyActionsForTest()
    setNativeExportJob(false)
    let tick = 0
    setTaskClockForTests({ now: () => (tick += 1000), setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (timer) => clearTimeout(timer), hidden: () => false })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    overrideNativeExportPollSleepForTests(null)
    setTaskClockForTests(null)
    resetBusyActionsForTest()
    setNativeExportJob(false)
    vi.restoreAllMocks()
})

function status(fields: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        ok: true, job: TOKEN, state: 'open', total: 0, index: 0, written: 0, missing: 0, bytesWritten: 0, synced: null,
        reason: null, key: null, file: null, missingKeys: [], missingNext: null, ...fields,
    }
}

async function rejectionOf(work: Promise<unknown>): Promise<unknown> {
    try {
        await work
    } catch (error) {
        return error
    }
    throw new Error('expected the call to reject')
}

//#region reply parsing

describe('the command wrappers parse the contract shapes and treat everything else as a failure', () => {
    test('open_path: a job, each refusal with what Rust left, and the no-answer host', async () => {
        box.script = () => ({ ok: true, job: TOKEN })
        expect(await nativeExportOpenPath('C:/x.bin')).toEqual({ kind: 'job', job: TOKEN })
        expect(box.calls[0]).toEqual({ command: 'native_export_open_path', args: { path: 'C:/x.bin' } })
        for (const touched of ['none', 'removed', 'kept'] as const) {
            box.script = () => ({ refused: 'busy', touched })
            expect(await nativeExportOpenPath('C:/x.bin')).toEqual({ kind: 'refused', reason: 'busy', touched })
        }
        // An `undefined` or `null` answer is a refusal `unavailable` that touched nothing (the JS route runs).
        for (const answer of [undefined, null]) {
            box.script = () => answer
            expect(await nativeExportOpenPath('C:/x.bin')).toEqual({ kind: 'refused', reason: 'unavailable', touched: 'none' })
        }
    })

    test('open_path: a reply of no known shape is a NativeExportError, a rejected invoke is NativeExportRejected with its text', async () => {
        const bad: unknown[] = ['text', 7, [], { ok: true }, { ok: true, job: 5 }, { refused: 'busy' }, { refused: 'busy', touched: 'maybe' }, { error: 'x' }, {}]
        for (const answer of bad) {
            box.script = () => answer
            const error = await rejectionOf(nativeExportOpenPath('C:/x.bin'))
            expect(error, JSON.stringify(answer)).toBeInstanceOf(NativeExportError)
            expect((error as NativeExportError).reason).toBe('badReply')
        }
        box.script = () => { throw 'Command native_export_open_path not found' }
        const rejected = await rejectionOf(nativeExportOpenPath('C:/x.bin'))
        expect(rejected).toBeInstanceOf(NativeExportRejected)
        expect((rejected as NativeExportRejected).text).toBe('Command native_export_open_path not found')
    })

    const URI = 'content://com.example.documents/document/1'

    test('open_uri: the same replies as open_path, sent with the uri', async () => {
        box.script = () => ({ ok: true, job: TOKEN })
        expect(await nativeExportOpenUri(URI)).toEqual({ kind: 'job', job: TOKEN })
        expect(box.calls[0]).toEqual({ command: 'native_export_open_uri', args: { uri: URI } })
        for (const [reason, touched] of [['target', 'none'], ['busy', 'none'], ['open-failed', 'kept'], ['notFile', 'kept']] as const) {
            box.script = () => ({ refused: reason, touched })
            expect(await nativeExportOpenUri(URI)).toEqual({ kind: 'refused', reason, touched })
        }
        for (const answer of [undefined, null]) {
            box.script = () => answer
            expect(await nativeExportOpenUri(URI)).toEqual({ kind: 'refused', reason: 'unavailable', touched: 'none' })
        }
    })

    test('open_uri: a reply of no known shape is a NativeExportError, a rejected invoke is NativeExportRejected with its text', async () => {
        const bad: unknown[] = ['text', 7, [], { ok: true }, { ok: true, job: 5 }, { refused: 'busy' }, { refused: 'busy', touched: 'maybe' }, { error: 'x' }, {}]
        for (const answer of bad) {
            box.script = () => answer
            const error = await rejectionOf(nativeExportOpenUri(URI))
            expect(error, JSON.stringify(answer)).toBeInstanceOf(NativeExportError)
            expect((error as NativeExportError).reason).toBe('badReply')
            expect((error as NativeExportError).message).toContain('native_export_open_uri')
        }
        box.script = () => { throw 'Command native_export_open_uri not found' }
        const rejected = await rejectionOf(nativeExportOpenUri(URI))
        expect(rejected).toBeInstanceOf(NativeExportRejected)
        expect((rejected as NativeExportRejected).text).toBe('Command native_export_open_uri not found')
    })

    test('seal: ok, an I/O refusal (the page may fall back) and every other answer as a failure with its reason', async () => {
        box.script = () => ({ ok: true })
        expect(await nativeExportSeal(TOKEN)).toBe('ok')
        box.script = () => ({ refused: 'io' })
        expect(await nativeExportSeal(TOKEN)).toBe('refusedIo')
        for (const [answer, reason] of [[{ error: 'badStaging' }, 'badStaging'], [{ error: 'state' }, 'state'], [{ refused: 'noJob' }, 'noJob'], [{}, 'badReply']] as const) {
            box.script = () => answer
            const error = await rejectionOf(nativeExportSeal(TOKEN))
            expect((error as NativeExportError).reason, JSON.stringify(answer)).toBe(reason)
        }
    })

    test('keys: the total, the over-bound refusal and a page error', async () => {
        box.script = () => ({ ok: true, total: 3 })
        expect(await nativeExportKeys(TOKEN, ['assets/a', 'assets/b', 'assets/c'])).toEqual({ kind: 'ok', total: 3 })
        expect(box.calls[0].args).toEqual({ job: TOKEN, keys: ['assets/a', 'assets/b', 'assets/c'] })
        box.script = () => ({ refused: 'overBound' })
        expect(await nativeExportKeys(TOKEN, ['assets/a'])).toEqual({ kind: 'overBound' })
        box.script = () => ({ error: 'page' })
        expect(((await rejectionOf(nativeExportKeys(TOKEN, ['assets/a']))) as NativeExportError).reason).toBe('page')
        box.script = () => ({ ok: true })
        expect(((await rejectionOf(nativeExportKeys(TOKEN, ['assets/a']))) as NativeExportError).reason).toBe('badReply')
    })

    test('take: the output byte count; an index or staging error carries its reason; a count that is not a number is bad', async () => {
        box.script = () => ({ ok: true, bytesWritten: 1234 })
        expect(await nativeExportTake(TOKEN, 2)).toBe(1234)
        expect(box.calls[0].args).toEqual({ job: TOKEN, n: 2 })
        for (const reason of ['index', 'badStaging', 'io', 'state']) {
            box.script = () => ({ error: reason })
            expect(((await rejectionOf(nativeExportTake(TOKEN, 0))) as NativeExportError).reason).toBe(reason)
        }
        for (const answer of [{ ok: true }, { ok: true, bytesWritten: '5' }, { ok: true, bytesWritten: Number.NaN }]) {
            box.script = () => answer
            expect(((await rejectionOf(nativeExportTake(TOKEN, 0))) as NativeExportError).reason).toBe('badReply')
        }
    })

    test('start: ok passes; notSealed and badStaging fail with their reasons', async () => {
        box.script = () => ({ ok: true })
        await nativeExportStart(TOKEN)
        for (const reason of ['notSealed', 'badStaging']) {
            box.script = () => ({ error: reason })
            expect(((await rejectionOf(nativeExportStart(TOKEN))) as NativeExportError).reason).toBe(reason)
        }
    })

    test('status and boot: every field, the missing-key page argument, and unknown states or non-text keys are rejected', async () => {
        box.script = () => status({ state: 'done', total: 4, index: 4, written: 3, missing: 1, bytesWritten: 99, synced: true, file: null, missingKeys: ['assets/m'], missingNext: 7 })
        const parsed = await nativeExportStatus(TOKEN, 3)
        expect(parsed).toEqual({
            job: TOKEN, state: 'done', total: 4, index: 4, written: 3, missing: 1, bytesWritten: 99, synced: true,
            reason: null, key: null, file: null, missingKeys: ['assets/m'], missingNext: 7,
        })
        expect(box.calls[0].args).toEqual({ job: TOKEN, missingFrom: 3 })
        await nativeExportStatus()
        expect(box.calls[1].args).toEqual({ job: null, missingFrom: null })
        box.script = () => status({ state: 'failed', reason: 'size', key: 'assets/k', file: 'removed' })
        expect(await nativeExportBoot()).toMatchObject({ state: 'failed', reason: 'size', key: 'assets/k', file: 'removed' })
        expect(box.calls[2].command).toBe('native_export_boot')
        box.script = () => status({ job: null, state: 'none' })
        expect((await nativeExportBoot()).job).toBeNull()
        for (const answer of [status({ state: 'paused' }), status({ missingKeys: ['a', 3] }), status({ total: 'x' }), { refused: 'noJob' }, 'nope']) {
            box.script = () => answer
            expect(await rejectionOf(nativeExportStatus(TOKEN)), JSON.stringify(answer)).toBeInstanceOf(NativeExportError)
        }
    })

    test('abort: the file outcome, busy, a gone job; an ok without a recognisable file is kept; anything else fails', async () => {
        for (const file of ['removed', 'kept', 'untouched'] as const) {
            box.script = () => ({ ok: true, file })
            expect(await nativeExportAbort(TOKEN)).toBe(file)
        }
        box.script = () => ({ ok: true })
        expect(await nativeExportAbort(TOKEN)).toBe('kept')
        box.script = () => ({ ok: true, file: 'vanished' })
        expect(await nativeExportAbort(TOKEN)).toBe('kept')
        box.script = () => ({ refused: 'busy' })
        expect(await nativeExportAbort(TOKEN)).toBe('busy')
        box.script = () => ({ refused: 'noJob' })
        expect(await nativeExportAbort(TOKEN)).toBe('gone')
        box.script = () => ({ error: 'io' })
        expect(await rejectionOf(nativeExportAbort(TOKEN))).toBeInstanceOf(NativeExportError)
    })

    test('close: only `ok` with `closed: released` is released; every other answer is named, never taken for released', async () => {
        const cases: [unknown, string][] = [
            [{ ok: true, closed: 'released' }, 'released'],
            [{ refused: 'busy' }, 'busy'],
            [{ refused: 'notEmpty' }, 'notEmpty'],
            [{ refused: 'noJob' }, 'noJob'],
            [{ ok: true }, 'other'],
            [{ ok: true, closed: 'kept' }, 'other'],
            [{ closed: 'released' }, 'other'],
            [{ error: 'io' }, 'other'],
            [{ refused: 'other' }, 'other'],
        ]
        for (const [answer, expected] of cases) {
            box.script = () => answer
            expect(await nativeExportClose(TOKEN), JSON.stringify(answer)).toBe(expected)
        }
    })

    test('outcomeOfNativeFile maps removed to deleted, untouched to untouched and everything else (kept, no answer) to kept', () => {
        expect(outcomeOfNativeFile('removed')).toBe('deleted')
        expect(outcomeOfNativeFile('untouched')).toBe('untouched')
        expect(outcomeOfNativeFile('kept')).toBe('kept')
        expect(outcomeOfNativeFile(null)).toBe('kept')
    })
})

describe('eligibility, key paging and staging names', () => {
    test('the native route runs on a desktop or Android Tauri page, never for a server export or another platform', () => {
        expect(nativeExportEligible()).toBe(true)
        expect(nativeExportEligible(true)).toBe(false)
        box.os = 'android'
        expect(nativeExportEligible()).toBe(true)
        expect(nativeExportEligible(true)).toBe(false)
        box.os = 'ios'
        expect(nativeExportEligible()).toBe(false)
        box.os = 'linux'
        expect(nativeExportEligible()).toBe(true)
        box.isTauri = false
        expect(nativeExportEligible()).toBe(false)
    })

    // T19: the knob parse is pure; a stored value counts only in a measurement build.
    test('T19: parseNativeExportKnob takes exact lowercase tokens (android is a no-op) and nothing else', () => {
        const off = { refuseOpen: false, rejectStaging: false }
        expect(parseNativeExportKnob(true, null)).toEqual(off)
        expect(parseNativeExportKnob(true, '')).toEqual(off)
        expect(parseNativeExportKnob(true, 'on')).toEqual(off)
        expect(parseNativeExportKnob(true, 'android')).toEqual(off)
        expect(parseNativeExportKnob(true, 'android,refuse-open')).toEqual({ refuseOpen: true, rejectStaging: false })
        expect(parseNativeExportKnob(true, 'android,reject-staging')).toEqual({ refuseOpen: false, rejectStaging: true })
        expect(parseNativeExportKnob(true, 'reject-staging,refuse-open,android')).toEqual({ refuseOpen: true, rejectStaging: true })
        expect(parseNativeExportKnob(true, 'refuse-open')).toEqual({ refuseOpen: true, rejectStaging: false })
        expect(parseNativeExportKnob(true, 'reject-staging')).toEqual({ refuseOpen: false, rejectStaging: true })
        for (const refused of [' android', 'android ', 'Android', 'ANDROID', 'android, refuse-open', 'android,', ',android', 'android,refuse-open,other', 'android;refuse-open', 'android,Refuse-Open']) {
            expect(parseNativeExportKnob(true, refused), JSON.stringify(refused)).toEqual(off)
        }
        for (const stored of ['android', 'android,refuse-open', 'android,reject-staging', 'refuse-open', 'reject-staging']) {
            expect(parseNativeExportKnob(false, stored), `a normal build ignores ${stored}`).toEqual(off)
        }
    })

    test('T19: readNativeExportKnob reads the stored key in a measurement build and is off when it is absent', () => {
        localStorage.removeItem('risu-measure-native-export')
        expect(readNativeExportKnob()).toEqual({ refuseOpen: false, rejectStaging: false })
        localStorage.setItem('risu-measure-native-export', 'android,refuse-open')
        try {
            expect(readNativeExportKnob()).toEqual({ refuseOpen: true, rejectStaging: false })
        } finally {
            localStorage.removeItem('risu-measure-native-export')
        }
    })

    test('pageExportKeys keeps order and stays inside the per-call key and key-text bounds', () => {
        const keys = Array.from({ length: NATIVE_EXPORT_KEYS_PER_CALL * 2 + 5 }, (_, i) => `assets/k${i}`)
        const pages = pageExportKeys(keys)
        expect(pages.map((page) => page.length)).toEqual([NATIVE_EXPORT_KEYS_PER_CALL, NATIVE_EXPORT_KEYS_PER_CALL, 5])
        expect(pages.flat()).toEqual(keys)
        const longKey = (i: number) => `assets/${String(i).padStart(4, '0')}${'x'.repeat(NATIVE_EXPORT_KEY_TEXT_PER_CALL / 4 - 12)}`
        const long = Array.from({ length: 9 }, (_, i) => longKey(i))
        const textPages = pageExportKeys(long)
        const encoder = new TextEncoder()
        for (const page of textPages) {
            expect(page.reduce((n, key) => n + encoder.encode(key).length, 0)).toBeLessThanOrEqual(NATIVE_EXPORT_KEY_TEXT_PER_CALL)
        }
        expect(textPages.length).toBeGreaterThan(1)
        expect(textPages.flat()).toEqual(long)
        expect(pageExportKeys([])).toEqual([])
        // Multi-byte text counts in bytes, not characters.
        const wide = Array.from({ length: 3 }, (_, i) => `assets/${i}${'\u3042'.repeat(NATIVE_EXPORT_KEY_TEXT_PER_CALL / 3 / 3)}`)
        expect(pageExportKeys(wide).length).toBeGreaterThan(1)
    })

    test('the staging keys sit in derived/export-staging under the job token', () => {
        expect(exportDatabaseStagingKey(TOKEN)).toBe(`derived/export-staging/${TOKEN}-db.bin`)
        expect(exportPieceStagingKey(TOKEN, 3)).toBe(`derived/export-staging/${TOKEN}-p3.bin`)
    })

    test('the native card lists its six steps in the real order, and the full card steps do not leak in', () => {
        const ids = nativeBackupCard().def.steps.map((step) => step.id)
        expect(ids).toEqual(['collect', 'sizes', 'nativeDatabase', 'nativePageEntries', 'nativeAssets', 'nativeFinish'])
    })
})

//#endregion

//#region NativeExportWriter

/** `size` bytes of a sequence that differs between positions and between seeds. */
function sequence(size: number, seed: number): Uint8Array {
    const out = new Uint8Array(size)
    let state = (seed * 2654435761) >>> 0 || 1
    for (let i = 0; i < size; i++) {
        state ^= state << 13
        state >>>= 0
        state ^= state >>> 17
        state ^= state << 5
        state >>>= 0
        out[i] = state & 0xff
    }
    return out
}

function staged(key: string): Uint8Array | undefined {
    return fakeFs.files.get(key)
}

function sameBytes(a: Uint8Array | undefined, b: Uint8Array): boolean {
    return a !== undefined && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0
}

/** The sizes of the raw chunk calls of one staging key, in call order. */
function chunkSizes(key: string): number[] {
    return desktop.rawCalls.filter((call) => call.key === key).map((call) => call.size)
}

const KEY = 'derived/export-staging/w-p0.bin'

describe('NativeExportWriter stages the bytes it was given, in chunks it owns (T16)', () => {
    test('T16: a caller that overwrites its buffer after every write still stages the original bytes, in CHUNK_MAX chunks', async () => {
        const writer = new NativeExportWriter({ keyOf: () => KEY, pieceBytes: null, onFinished: async () => { } })
        const original = sequence(10 * MIB + 123, 7)
        const callerBuffer = new Uint8Array(1 * MIB + 17)
        for (let at = 0; at < original.length; at += callerBuffer.length) {
            const part = original.subarray(at, Math.min(at + callerBuffer.length, original.length))
            callerBuffer.set(part, 0)
            await writer.write(callerBuffer.subarray(0, part.length))
            callerBuffer.fill(0xee)
        }
        await writer.close()
        expect(sameBytes(staged(KEY), original)).toBe(true)
        const sizes = chunkSizes(KEY)
        expect(sizes.slice(0, -1).every((size) => size === CHUNK_MAX), JSON.stringify(sizes)).toBe(true)
        expect(sizes[sizes.length - 1]).toBeLessThanOrEqual(CHUNK_MAX)
        expect(sizes.reduce((n, size) => n + size, 0)).toBe(original.length)
    })

    test('T16: a write larger than one chunk is copied before the caller may touch it, and a chunk is never rewritten after it was handed on', async () => {
        const writer = new NativeExportWriter({ keyOf: () => KEY, pieceBytes: null, onFinished: async () => { } })
        const first = sequence(9 * MIB, 11)
        const second = sequence(5 * MIB, 12)
        const callerBuffer = new Uint8Array(9 * MIB)
        callerBuffer.set(first)
        await writer.write(callerBuffer)
        callerBuffer.fill(0x55)
        callerBuffer.set(second, 0)
        await writer.write(callerBuffer.subarray(0, second.length))
        callerBuffer.fill(0x77)
        await writer.close()
        const expected = new Uint8Array(first.length + second.length)
        expected.set(first, 0)
        expected.set(second, first.length)
        expect(sameBytes(staged(KEY), expected)).toBe(true)
    })

    test('pieces are cut at pieceBytes, each is finished and then reported in order, and the final tail is its own piece', async () => {
        const finished: { index: number, size: number | undefined, sawNextKey: boolean }[] = []
        const keyOf = (index: number) => `derived/export-staging/w-p${index}.bin`
        const piece = 6 * MIB
        const writer = new NativeExportWriter({
            keyOf,
            pieceBytes: piece,
            onFinished: async (index) => {
                finished.push({ index, size: staged(keyOf(index))?.length, sawNextKey: chunkSizes(keyOf(index + 1)).length > 0 })
            },
        })
        const original = sequence(2 * piece + 777, 21)
        for (let at = 0; at < original.length; at += 3 * MIB + 5) {
            await writer.write(original.subarray(at, Math.min(at + 3 * MIB + 5, original.length)))
        }
        await writer.close()
        expect(finished).toEqual([
            { index: 0, size: piece, sawNextKey: false },
            { index: 1, size: piece, sawNextKey: false },
            { index: 2, size: 777, sawNextKey: false },
        ])
        expect(writer.finishedFiles).toBe(3)
        const joined = new Uint8Array(original.length)
        let at = 0
        for (let i = 0; i < 3; i++) {
            const bytes = staged(keyOf(i))!
            joined.set(bytes, at)
            at += bytes.length
        }
        expect(sameBytes(joined, original)).toBe(true)
        for (let i = 0; i < 2; i++) {
            const sizes = chunkSizes(keyOf(i))
            expect(sizes.slice(0, -1).every((size) => size === CHUNK_MAX), `piece ${i}: ${JSON.stringify(sizes)}`).toBe(true)
        }
    })

    test('a piece is not cut early and EXPORT_PIECE_BYTES is the 32 MiB the plan names', async () => {
        expect(EXPORT_PIECE_BYTES).toBe(32 * MIB)
        const finished: number[] = []
        const writer = new NativeExportWriter({ keyOf: (index) => `derived/export-staging/w-p${index}.bin`, pieceBytes: 6 * MIB, onFinished: async (index) => { finished.push(index) } })
        await writer.write(sequence(6 * MIB - 1, 31))
        expect(finished).toEqual([])
        await writer.write(sequence(1, 32))
        expect(finished).toEqual([])
        await writer.close()
        expect(finished).toEqual([0])
    })

    test('the next piece is not staged while the previous take is in flight', async () => {
        const keyOf = (index: number) => `derived/export-staging/w-p${index}.bin`
        let release: () => void = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        const takeStarted = vi.fn()
        const writer = new NativeExportWriter({
            keyOf,
            pieceBytes: 4 * MIB,
            onFinished: async (index) => {
                if (index === 0) {
                    takeStarted()
                    await gate
                }
            },
        })
        await writer.write(sequence(4 * MIB, 41))
        const pending = writer.write(sequence(MIB, 42))
        await vi.waitFor(() => expect(takeStarted).toHaveBeenCalledTimes(1))
        for (let i = 0; i < 20; i++) {
            await Promise.resolve()
        }
        expect(chunkSizes(keyOf(1)), 'nothing of piece 1 is sent before the take of piece 0 answered').toEqual([])
        release()
        await pending
        await writer.close()
        expect(staged(keyOf(1))?.length).toBe(MIB)
    })

    test('a writer that staged nothing still finishes one empty file, and a cut with nothing after it adds no empty piece', async () => {
        const finished: number[] = []
        const empty = new NativeExportWriter({ keyOf: (index) => `derived/export-staging/e-p${index}.bin`, pieceBytes: 4 * MIB, onFinished: async (index) => { finished.push(index) } })
        await empty.close()
        expect(finished).toEqual([0])
        expect(staged('derived/export-staging/e-p0.bin')?.length).toBe(0)
        const cut: number[] = []
        const writer = new NativeExportWriter({ keyOf: (index) => `derived/export-staging/c-p${index}.bin`, pieceBytes: 4 * MIB, onFinished: async (index) => { cut.push(index) } })
        await writer.write(sequence(4 * MIB, 51))
        await writer.close()
        expect(cut).toEqual([0])
        expect(staged('derived/export-staging/c-p1.bin')).toBeUndefined()
    })

    test('abort gives up the unfinished file and the writer takes no more bytes', async () => {
        const writer = new NativeExportWriter({ keyOf: () => KEY, pieceBytes: null, onFinished: async () => { } })
        await writer.write(sequence(5 * MIB, 61))
        await writer.abort()
        expect(staged(KEY)).toBeUndefined()
        expect([...fakeFs.files.keys()].filter((key) => key.endsWith('.tmp'))).toEqual([])
        await expect(writer.write(sequence(1, 62))).rejects.toThrow()
    })

    test('a rejection of the chunked writer is a NativeStagingError with the disk text, and it is the same error from every later call', async () => {
        box.chunkFailure = (key) => key === KEY
        const writer = new NativeExportWriter({ keyOf: () => KEY, pieceBytes: null, onFinished: async () => { } })
        // The chunked writer reports a queued chunk's failure at a later call, so the first rejection may come from any of these.
        const first = await rejectionOf((async () => {
            await writer.write(sequence(5 * MIB, 71))
            await writer.write(sequence(MIB, 72))
            await writer.close()
        })())
        expect(first).toBeInstanceOf(NativeStagingError)
        expect((first as Error).message).toContain('No space left on device')
        expect(await rejectionOf(writer.write(sequence(1, 73)))).toBe(first)
        expect(await rejectionOf(writer.close())).toBe(first)
        expect(staged(KEY)).toBeUndefined()
        expect([...fakeFs.files.keys()].filter((key) => key.endsWith('.tmp'))).toEqual([])
    })

    test('a rejection that only the final chunk meets (a small file) is a NativeStagingError too', async () => {
        box.chunkFailure = (key) => key === KEY
        const writer = new NativeExportWriter({ keyOf: () => KEY, pieceBytes: null, onFinished: async () => { } })
        await writer.write(sequence(1000, 81))
        const error = await rejectionOf(writer.close())
        expect(error).toBeInstanceOf(NativeStagingError)
        expect(staged(KEY)).toBeUndefined()
    })

    test('an error of onFinished (a failed take) passes through unchanged and ends the writer', async () => {
        const failure = new NativeExportError('badStaging', 'native_export_take did not succeed (badStaging)')
        const writer = new NativeExportWriter({ keyOf: (index) => `derived/export-staging/f-p${index}.bin`, pieceBytes: 4 * MIB, onFinished: async () => { throw failure } })
        await writer.write(sequence(4 * MIB, 91))
        expect(await rejectionOf(writer.write(sequence(10, 92)))).toBe(failure)
        expect(await rejectionOf(writer.write(sequence(10, 93)))).toBe(failure)
    })
})

//#endregion

//#region file target

describe('NativeExportFileTarget reports what became of the file through the abort answer', () => {
    test('a recorded outcome wins; otherwise the abort answer; a busy or unaskable abort leaves the file kept and the flag set', async () => {
        const answers = new Map<string, unknown>([['removed', { ok: true, file: 'removed' }], ['untouched', { ok: true, file: 'untouched' }]])
        for (const [name, answer] of answers) {
            box.script = () => answer
            setNativeExportJob(true)
            const target = new NativeExportFileTarget(TOKEN)
            expect(await target.settle()).toBe(name === 'removed' ? 'deleted' : 'untouched')
            expect(nativeExportJobActive()).toBe(false)
        }
        box.script = () => ({ ok: true, file: 'removed' })
        const known = new NativeExportFileTarget(TOKEN)
        known.known = 'kept'
        expect(await known.settle()).toBe('kept')
        // An abort that cannot release the job hands it to a quiet follow: the flag is still set when `settle` returns, and
        // it clears only once the follow sees the slot has let go of the job.
        overrideNativeExportPollSleepForTests(() => new Promise((resolve) => setTimeout(resolve, 0)))
        for (const abort of [() => ({ refused: 'busy' }), () => { throw 'boom' }]) {
            box.script = (command) => command === 'native_export_abort' ? abort() : status({ job: null, state: 'none' })
            setNativeExportJob(true)
            expect(await new NativeExportFileTarget(TOKEN).settle()).toBe('kept')
            expect(nativeExportJobActive()).toBe(true)
            await vi.waitFor(() => expect(nativeExportJobActive()).toBe(false))
        }
        expect(await new NativeExportFileTarget(null).settle()).toBe('kept')
    })
})

//#endregion

//#region poll

describe('pollNativeExport reads every missing key page and ends on the first terminal state', () => {
    test('missing keys come page by page from the start already seen; a job that is gone or still open throws', async () => {
        overrideNativeExportPollSleepForTests(async () => { })
        const all = Array.from({ length: 300 }, (_, i) => `assets/m${i}`)
        let polls = 0
        box.script = (_command, args) => {
            const from = (args?.missingFrom as number | null) ?? 0
            const page = all.slice(from, from + 256)
            polls += 1
            const terminal = polls >= 3
            return status({ state: terminal ? 'done' : 'writing', total: 300, index: 300, missing: 300, missingKeys: page, missingNext: from + page.length < all.length ? from + page.length : null })
        }
        const seen: number[] = []
        const end = await pollNativeExport(TOKEN, (_status, missing) => { seen.push(missing.length) })
        expect(end.status.state).toBe('done')
        expect(end.missing).toEqual(all)
        expect(seen.every((n) => n === 300)).toBe(true)
        for (const state of ['none', 'open']) {
            box.script = () => status({ state })
            expect(await rejectionOf(pollNativeExport(TOKEN, () => { }))).toBeInstanceOf(NativeExportError)
        }
    })

    // Compatibility guard (T-E3f): only a rejected invoke is retried; a reply the page cannot use ends the poll at once.
    test('a job that is gone and a reply that is not a status throw at once, after one status call', async () => {
        overrideNativeExportPollSleepForTests(async () => { })
        for (const answer of [{ refused: 'noJob' }, 'not an object']) {
            box.calls.length = 0
            box.script = () => answer
            expect(await rejectionOf(pollNativeExport(TOKEN, () => { }))).toBeInstanceOf(NativeExportError)
            expect(box.calls.filter((call) => call.command === 'native_export_status')).toHaveLength(1)
        }
    })

    // Regression reproducer (T-E3g, MC-8393): a rejected status read is read again, up to 20 rejections in a row.
    test('20 rejected reads in a row end the poll with the rejection, and a good read resets the count', async () => {
        overrideNativeExportPollSleepForTests(async () => { })
        let calls = 0
        box.script = () => {
            calls += 1
            if (calls <= 20) {
                throw 'the status read was rejected'
            }
            return status({ state: 'done', total: 1, index: 1 })
        }
        expect(await rejectionOf(pollNativeExport(TOKEN, () => { }))).toBeInstanceOf(NativeExportRejected)
        expect(calls).toBe(20)

        calls = 0
        box.script = () => {
            calls += 1
            if (calls <= 19 || (calls > 20 && calls <= 39)) {
                throw 'the status read was rejected'
            }
            return calls === 20 ? status({ state: 'writing', total: 1, index: 0 }) : status({ state: 'done', total: 1, index: 1 })
        }
        const end = await pollNativeExport(TOKEN, () => { })
        expect(end.status.state).toBe('done')
        expect(calls).toBe(40)
    })
})

//#endregion

//#region boot follow (T6)

const flush = async (rounds = 40) => {
    for (let i = 0; i < rounds; i++) {
        await Promise.resolve()
    }
}

function followScript(states: Record<string, unknown>[], extra: { close?: (n: number) => unknown } = {}) {
    let closes = 0
    let at = 0
    box.script = (command) => {
        if (command === 'native_export_boot' || command === 'native_export_status') {
            const next = states[Math.min(at, states.length - 1)]
            at += 1
            return next
        }
        if (command === 'native_export_abort') {
            return { ok: true, file: 'removed' }
        }
        if (command === 'native_export_close') {
            closes += 1
            return extra.close ? extra.close(closes) : { ok: true, closed: 'released' }
        }
        return {}
    }
}

const commandsCalled = () => box.calls.map((call) => call.command)

describe('the boot follow of a job a previous page left (T6)', () => {
    test('an empty slot shows nothing and sets nothing', async () => {
        box.script = () => status({ job: null, state: 'none' })
        await nativeExportAtBoot({ sleep: async () => { } })
        expect(commandsCalled()).toEqual(['native_export_boot'])
        expect(taskHostView()).toBeNull()
        expect(nativeExportJobActive()).toBe(false)
        expect(busyKinds()).toEqual([])
    })

    test('a job left open is aborted by its token at once, with no card, no flag, no busy entry and no notice', async () => {
        const { alertNormal, alertMd, alertError } = await import('src/ts/alert')
        box.script = (command) => command === 'native_export_boot' ? status({ state: 'open' }) : { ok: true, file: 'untouched' }
        await nativeExportAtBoot({ sleep: async () => { } })
        await flush()
        expect(box.calls.map((call) => [call.command, call.args])).toEqual([['native_export_boot', {}], ['native_export_abort', { job: TOKEN }]])
        expect(taskHostView()).toBeNull()
        expect(nativeExportJobActive()).toBe(false)
        expect(busyKinds()).toEqual([])
        expect(alertNormal).not.toHaveBeenCalled()
        expect(alertMd).not.toHaveBeenCalled()
        expect(alertError).not.toHaveBeenCalled()
    })

    test('an abort that rejects for an open job is swallowed (never throws at boot)', async () => {
        box.script = (command) => {
            if (command === 'native_export_boot') {
                return status({ state: 'open' })
            }
            throw 'abort failed'
        }
        await expect(nativeExportAtBoot({ sleep: async () => { } })).resolves.toBeUndefined()
        expect(nativeExportJobActive()).toBe(false)
    })

    test('a boot that rejects ends quietly', async () => {
        box.script = () => { throw 'broken' }
        await expect(nativeExportAtBoot({ sleep: async () => { } })).resolves.toBeUndefined()
        expect(nativeExportJobActive()).toBe(false)
        expect(taskHostView()).toBeNull()
    })

    test('a writing job sets the flag and the busy entry before the boot returns, shows the asset step, is not closed while it writes, and ends on done with both sentences', async () => {
        const writing = status({ state: 'writing', total: 10, index: 3 })
        followScript([writing, writing, writing, status({ state: 'done', total: 10, index: 10, bytesWritten: 5 })])
        await nativeExportAtBoot({ sleep: async () => { } })
        expect(nativeExportJobActive(), 'flag set when the boot returns').toBe(true)
        expect(busyKinds()).toContain('backupSave')
        await vi.waitFor(() => expect(taskHostView()?.state).toBe('done'))
        const view = taskHostView()!
        expect(view.steps.map((step) => step.label)).toEqual(nativeBackupCard().def.steps.map((step) => step.label))
        expect(view.result?.summary).toEqual([language.backupFinishedAfterReload, language.backupSnapshotNote])
        expect(commandsCalled().filter((command) => command === 'native_export_close')).toHaveLength(1)
        const lastClose = commandsCalled().lastIndexOf('native_export_close')
        expect(commandsCalled().slice(0, lastClose).filter((command) => command === 'native_export_close')).toEqual([])
        expect(box.calls[lastClose].args).toEqual({ job: TOKEN })
        expect(nativeExportJobActive()).toBe(false)
        expect(busyKinds()).toEqual([])
    })

    test.each([
        ['removed', 'deleted'],
        ['kept', 'kept'],
        ['untouched', 'untouched'],
    ] as const)('a job that ends failed with the file %s is told as %s, the flag and busy entry end after the close', async (file, told) => {
        const writing = status({ state: 'writing', total: 5, index: 1 })
        followScript([writing, writing, status({ state: 'failed', reason: 'size', file })])
        await nativeExportAtBoot({ sleep: async () => { } })
        await vi.waitFor(() => expect(taskHostView()?.state).toBe('failed'))
        const expected = told === 'untouched' ? language.backupFailedNothingWritten() : told === 'deleted' ? language.backupFailedFileDeleted(null) : language.backupFailedFileKept(null)
        expect(taskHostView()?.failure?.detail).toBe(expected)
        expect(nativeExportJobActive()).toBe(false)
        expect(busyKinds()).toEqual([])
    })

    test('a changed asset names its key, a too-large asset names its key with the file state', async () => {
        const writing = status({ state: 'writing', total: 5, index: 1 })
        followScript([writing, writing, status({ state: 'changed', key: 'assets/x.png', file: 'removed' })])
        await nativeExportAtBoot({ sleep: async () => { } })
        await vi.waitFor(() => expect(taskHostView()?.state).toBe('failed'))
        expect(taskHostView()?.failure?.detail).toBe(language.backupFailedFileDeleted(`'assets/x.png'`))
        resetTaskHostForTests()
        resetBusyActionsForTest()
        box.calls.length = 0
        followScript([writing, writing, status({ state: 'tooLarge', key: 'assets/y.bin', file: 'kept' })])
        await nativeExportAtBoot({ sleep: async () => { } })
        await vi.waitFor(() => expect(taskHostView()?.state).toBe('failed'))
        expect(taskHostView()?.failure?.detail).toBe(language.backupFailedAssetTooLarge(`'assets/y.bin'`, 'kept'))
    })

    test('a job already terminal at boot is closed and told once; a close that is not released is retried and keeps the flag set meanwhile', async () => {
        followScript([status({ state: 'done', total: 2, index: 2 })], { close: (n) => n < 3 ? { refused: 'busy' } : { ok: true, closed: 'released' } })
        await nativeExportAtBoot({ sleep: async () => { } })
        expect(nativeExportJobActive()).toBe(true)
        await vi.waitFor(() => expect(taskHostView()?.state).toBe('done'))
        expect(commandsCalled().filter((command) => command === 'native_export_close')).toHaveLength(3)
        expect(nativeExportJobActive()).toBe(false)
    })

    test('a close that never releases gives up after a bounded number of tries and leaves the flag set', async () => {
        followScript([status({ state: 'done', total: 2, index: 2 })], { close: () => ({ refused: 'notEmpty' }) })
        await nativeExportAtBoot({ sleep: async () => { } })
        await vi.waitFor(() => expect(busyKinds()).toEqual([]))
        const closes = commandsCalled().filter((command) => command === 'native_export_close').length
        expect(closes).toBeGreaterThan(1)
        expect(closes).toBeLessThan(100)
        expect(nativeExportJobActive()).toBe(true)
        expect(taskHostView()?.state).not.toBe('done')
    })

    test('followNativeExport: a job that is gone ends the follow, clears the flag and the busy entry', async () => {
        const busy = beginBusy('backupSave')
        setNativeExportJob(true)
        box.script = () => status({ job: null, state: 'none' })
        await followNativeExport(busy, TOKEN, { sleep: async () => { } })
        expect(nativeExportJobActive()).toBe(false)
        expect(busyKinds()).toEqual([])
    })

    test('the follow polls and closes only the boot token: when the slot holds another job it ends on noJob, closing nothing', async () => {
        const OTHER = 'ffffffffffffffff'
        let polls = 0
        box.script = (command, args) => {
            if (command === 'native_export_boot') {
                return status({ state: 'writing', total: 4, index: 1 })
            }
            if (command === 'native_export_status') {
                polls += 1
                // The slot answers for the job named in the call; an un-tokened call would see the later job.
                const asked = args?.job ?? null
                if (asked === null) {
                    return status({ job: OTHER, state: 'done', total: 2, index: 2 })
                }
                return asked === TOKEN && polls < 3 ? status({ state: 'writing', total: 4, index: 2 }) : { refused: 'noJob' }
            }
            return { ok: true, closed: 'released' }
        }
        await nativeExportAtBoot({ sleep: async () => { } })
        await vi.waitFor(() => expect(busyKinds()).toEqual([]))
        const statusCalls = box.calls.filter((call) => call.command === 'native_export_status')
        expect(statusCalls.length).toBeGreaterThanOrEqual(3)
        expect(statusCalls.every((call) => call.args?.job === TOKEN)).toBe(true)
        expect(commandsCalled()).not.toContain('native_export_close')
        expect(nativeExportJobActive()).toBe(false)
        expect(taskHostView()?.state).not.toBe('done')
    })

    test('a status that fails to read keeps polling and does not release the busy entry', async () => {
        let reads = 0
        box.script = (command) => {
            if (command === 'native_export_boot') {
                return status({ state: 'writing', total: 2, index: 0 })
            }
            if (command === 'native_export_status') {
                reads += 1
                if (reads < 3) {
                    throw 'transient'
                }
                return status({ state: 'done', total: 2, index: 2 })
            }
            return { ok: true, closed: 'released' }
        }
        await nativeExportAtBoot({ sleep: async () => { } })
        expect(busyKinds()).toContain('backupSave')
        await vi.waitFor(() => expect(taskHostView()?.state).toBe('done'))
        expect(reads).toBe(3)
    })
})

describe('the quiet follow of a job the page could not release', () => {
    const writing = status({ state: 'writing', total: 4, index: 1 })

    // A follow that never ends would starve the event loop on an instant sleep, so the wait gives up after 200 waits.
    function boundedSleep(): () => Promise<void> {
        let rounds = 0
        return async () => {
            rounds += 1
            if (rounds > 200) {
                throw new Error('the follow did not end')
            }
        }
    }

    // Every call the follow makes is checked for a card and a busy entry, so a leaked one fails at the moment it appears.
    function quietScript(answer: (command: string, n: number) => unknown): { cardSeen: () => boolean } {
        let cards = 0
        const counts = new Map<string, number>()
        box.script = (command) => {
            if (taskHostView() !== null || busyKinds().length > 0) {
                cards += 1
            }
            const n = (counts.get(command) ?? 0) + 1
            counts.set(command, n)
            return answer(command, n)
        }
        return { cardSeen: () => cards > 0 }
    }

    test('it polls its own token, never closes a writing job, closes the ended one and clears the flag, with no card and no busy entry', async () => {
        const watch = quietScript((command, n) => {
            if (command === 'native_export_status') {
                return n < 3 ? writing : status({ state: 'done', total: 4, index: 4 })
            }
            return { ok: true, closed: 'released' }
        })
        setNativeExportJob(true)
        await followNativeExport(null, TOKEN, { quiet: true, sleep: boundedSleep() })
        expect(commandsCalled()).toEqual(['native_export_status', 'native_export_status', 'native_export_status', 'native_export_close'])
        expect(box.calls.every((call) => call.args?.job === TOKEN)).toBe(true)
        expect(nativeExportJobActive()).toBe(false)
        expect(watch.cardSeen()).toBe(false)
        expect(taskHostView()).toBeNull()
        expect(busyKinds()).toEqual([])
    })

    test.each([
        ['noJob', { refused: 'noJob' }],
        ['none', status({ job: null, state: 'none' })],
    ])('it ends and clears the flag when the status answers %s', async (_name, answer) => {
        quietScript(() => answer)
        setNativeExportJob(true)
        await followNativeExport(null, TOKEN, { quiet: true, sleep: boundedSleep() })
        expect(nativeExportJobActive()).toBe(false)
        expect(taskHostView()).toBeNull()
    })

    // The flag has to stay set while the abort is refused or rejected: Rust still holds the job.
    test('an open job is aborted again until the abort answers, and the flag clears only then', async () => {
        const flagAtAbort: boolean[] = []
        quietScript((command, n) => {
            if (command === 'native_export_abort') {
                flagAtAbort.push(nativeExportJobActive())
                if (n === 1) {
                    return { refused: 'busy' }
                }
                if (n === 2) {
                    throw 'the abort was rejected'
                }
                return { ok: true, file: 'removed' }
            }
            return status({ state: 'open' })
        })
        setNativeExportJob(true)
        await followNativeExport(null, TOKEN, { quiet: true, sleep: boundedSleep() })
        expect(commandsCalled().filter((command) => command === 'native_export_abort')).toHaveLength(3)
        expect(flagAtAbort).toEqual([true, true, true])
        expect(nativeExportJobActive()).toBe(false)
        expect(taskHostView()).toBeNull()
    })

    test('an open job whose abort answers the job is gone ends the follow and clears the flag', async () => {
        quietScript((command) => command === 'native_export_abort' ? { refused: 'noJob' } : status({ state: 'open' }))
        setNativeExportJob(true)
        await followNativeExport(null, TOKEN, { quiet: true, sleep: boundedSleep() })
        expect(commandsCalled().filter((command) => command === 'native_export_abort')).toHaveLength(1)
        expect(nativeExportJobActive()).toBe(false)
    })
})

//#endregion

//#region sweep flag (T7)

describe('the asset sweep stops while a native export job may exist (T7)', () => {
    test('T7: shouldStop reads the export flag live on every call', async () => {
        vi.resetModules()
        const sweep = { env: null as null | { shouldStop(): boolean } }
        const flag = { on: false }
        vi.doMock('src/ts/drive/nativeImport', () => ({ nativeImportJobActive: () => false }))
        vi.doMock('src/ts/drive/nativeExportFlag', () => ({ nativeExportJobActive: () => flag.on }))
        vi.doMock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
        vi.doMock('src/ts/storage/store2/sweep/run', () => ({
            runAssetSweep: vi.fn(async (env: { shouldStop(): boolean }) => {
                sweep.env = env
                return { status: 'skipped' }
            }),
        }))
        vi.doMock('src/ts/globalApi.svelte', () => ({
            getUncleanablesSync: () => [],
            assetsWrittenThisPageCount: () => 0,
            listAssetsWrittenThisPage: () => [],
            holdsOwnTabPresence: () => false,
            isSaveClean: () => true,
            releaseAssetObjectUrl: () => { },
            getSaveMarkCount: () => 0,
        }))
        vi.doMock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({}) }))
        vi.doMock('src/ts/storage/store2/saveLoop', () => ({ isSaveLoopParked: () => false }))
        vi.doMock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
        vi.doMock('src/ts/storage/assetDeleteHold', () => ({ holdAssetDeletion: (remove: () => void) => remove() }))
        try {
            const maintenance = await import('src/ts/storage/store2/maintenance')
            const busy = await import('src/ts/process/memory/busyActions')
            busy.resetBusyActionsForTest()
            maintenance.resetMaintenanceForTests()
            vi.spyOn(console, 'info').mockImplementation(() => { })
            const session = { kind: 'tauri', backend: {}, decision: { row: 5, mode: 'normal' } }
            await maintenance.runManualCleanUp(
                { progress: () => { }, confirm: async () => false } as unknown as Parameters<typeof maintenance.runManualCleanUp>[0],
                { session: () => session as never, store: async () => ({}) as never },
            )
            const env = sweep.env
            if (env === null) {
                throw new Error('the sweep was not run')
            }
            expect(env.shouldStop()).toBe(false)
            flag.on = true
            expect(env.shouldStop()).toBe(true)
            flag.on = false
            expect(env.shouldStop()).toBe(false)
        } finally {
            vi.doUnmock('src/ts/drive/nativeImport')
            vi.doUnmock('src/ts/drive/nativeExportFlag')
            vi.doUnmock('src/ts/storage/pageStorageMode')
            vi.doUnmock('src/ts/storage/store2/sweep/run')
            vi.doUnmock('src/ts/globalApi.svelte')
            vi.doUnmock('src/ts/storage/database.svelte')
            vi.doUnmock('src/ts/storage/store2/saveLoop')
            vi.doUnmock('src/ts/drive/restoreInProgress')
            vi.doUnmock('src/ts/storage/assetDeleteHold')
            vi.resetModules()
        }
    })
})

//#endregion
