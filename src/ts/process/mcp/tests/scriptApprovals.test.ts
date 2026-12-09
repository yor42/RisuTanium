import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))

import {
    approveScript, clearScriptApprovalsForRestore, lookupScriptApproval, readScriptApprovalsStatus, removeWorkspaceScriptApprovals,
    resetCorruptScriptApprovals, resetScriptApprovalsForTests, revokeScriptApproval, SCRIPT_APPROVALS_KEY,
} from '../scriptApprovals'

const GOLDEN = '931b725c0952f3f44273d527d98dfde14d8b9e93ae8389759bba6442c824a82f'
const OTHER = 'a'.repeat(64)
const AT = 1700000000000
const GOLDEN_BYTES = `{"v":1,"approvals":{"w1":{"aaaaaaaa":{"hash":"${GOLDEN}","at":${AT}}}}}`
const EMPTY_V1 = '{"v":1,"approvals":{}}'
const NEWER_BYTES = GOLDEN_BYTES.replace('{"v":1,', '{"v":2,')
const E5_BYTES = `{"v":1,"approvals":{"w1":"x","w2":{"aaaaaaaa":{"hash":"${GOLDEN}","at":${AT}}}}}`
const CORRUPT: [string, Uint8Array][] = [
    ['broken json', new TextEncoder().encode('{')],
    ['an array', new TextEncoder().encode('[]')],
    ['v as a string', new TextEncoder().encode('{"v":"1"}')],
    ['v below 1', new TextEncoder().encode('{"v":0,"approvals":{}}')],
    ['approvals as an array', new TextEncoder().encode('{"v":1,"approvals":[]}')],
    ['invalid UTF-8', new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])],
    ['a non-object workspace value', new TextEncoder().encode(E5_BYTES)],
]

let store: MemoryByteStore
const put = (text: string | Uint8Array): void => {
    store.files.set(SCRIPT_APPROVALS_KEY, typeof text === 'string' ? new TextEncoder().encode(text) : text)
}
const text = (): string => new TextDecoder().decode(store.files.get(SCRIPT_APPROVALS_KEY)!)
const bytesOf = (): number[] => Array.from(store.files.get(SCRIPT_APPROVALS_KEY)!)
const readsOfKey = (): number => store.reads.filter(key => key === SCRIPT_APPROVALS_KEY).length
const writesOfKey = (): number => store.writes.filter(key => key === SCRIPT_APPROVALS_KEY).length

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetScriptApprovalsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('the approvals file and its lookups', () => {
    test('B6 an approval is written as the golden bytes and honoured only at its hash', async () => {
        expect(await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)).toEqual({ ok: true })
        expect(text()).toBe(GOLDEN_BYTES)
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(true)
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', OTHER)).toBe(false)
        expect(await lookupScriptApproval('w1', 'bbbbbbbb', GOLDEN)).toBe(false)
        expect(await lookupScriptApproval('w2', 'aaaaaaaa', GOLDEN)).toBe(false)
    })

    test('B6 every lookup reads the file exactly once, and a raw write between two lookups is seen', async () => {
        await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)
        const before = readsOfKey()
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(true)
        expect(readsOfKey() - before).toBe(1)
        put(EMPTY_V1)
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(false)
        expect(readsOfKey() - before).toBe(2)
    })

    test('B6 a script entry with an extra key is not honoured and survives another approval as parsed', async () => {
        put(`{"v":1,"approvals":{"w1":{"aaaaaaaa":{"hash":"${GOLDEN}","at":1,"x":1}}}}`)
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(false)
        expect(await approveScript('w1', 'bbbbbbbb', OTHER, AT)).toEqual({ ok: true })
        expect(JSON.parse(text())).toEqual({
            v: 1,
            approvals: { w1: { aaaaaaaa: { hash: GOLDEN, at: 1, x: 1 }, bbbbbbbb: { hash: OTHER, at: AT } } },
        })
    })

    test('B6 an entry whose hash is not a string is not honoured and is kept', async () => {
        put('{"v":1,"approvals":{"w1":{"aaaaaaaa":{"hash":5,"at":1},"cccccccc":"x"}}}')
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(false)
        expect(await lookupScriptApproval('w1', 'cccccccc', GOLDEN)).toBe(false)
        await approveScript('w1', 'bbbbbbbb', OTHER, AT)
        expect(JSON.parse(text()).approvals.w1.aaaaaaaa).toEqual({ hash: 5, at: 1 })
        expect(JSON.parse(text()).approvals.w1.cccccccc).toBe('x')
    })

    test('B6 top-level keys of an ok file are kept after the approvals', async () => {
        put(`{"v":1,"approvals":{},"later":{"k":1}}`)
        await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)
        expect(text()).toBe(`{"v":1,"approvals":{"w1":{"aaaaaaaa":{"hash":"${GOLDEN}","at":${AT}}}},"later":{"k":1}}`)
    })

    test('B6 a top-level __proto__ key of an ok file is kept after the approvals as an ordinary key', async () => {
        put(`{"v":1,"approvals":{},"__proto__":{"k":1}}`)
        await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)
        expect(text()).toBe(`{"v":1,"approvals":{"w1":{"aaaaaaaa":{"hash":"${GOLDEN}","at":${AT}}}},"__proto__":{"k":1}}`)
    })

    test.each([['a v:2 file', NEWER_BYTES, 'newer'], ...CORRUPT.map(([name, bytes]): [string, Uint8Array | string, string] => [name, bytes, 'unreadable'])])(
        'B6 %s approves nothing, refuses every write and keeps its bytes', async (_name, bytes, reason) => {
            put(bytes)
            const before = bytesOf()
            const writes = writesOfKey()
            expect(await lookupScriptApproval('w2', 'aaaaaaaa', GOLDEN)).toBe(false)
            expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(false)
            expect(await approveScript('w1', 'bbbbbbbb', OTHER, AT)).toEqual({ ok: false, reason })
            expect(await approveScript('w2', 'bbbbbbbb', OTHER, AT)).toEqual({ ok: false, reason })
            expect(await revokeScriptApproval('w2', 'aaaaaaaa')).toEqual({ ok: false, reason })
            expect(await removeWorkspaceScriptApprovals('w2')).toBe(false)
            expect(bytesOf()).toEqual(before)
            expect(writesOfKey()).toBe(writes)
        })

    test('B6 a revoke over an absent file writes nothing and the key stays absent', async () => {
        expect(await revokeScriptApproval('w1', 'aaaaaaaa')).toEqual({ ok: true })
        expect(await removeWorkspaceScriptApprovals('w1')).toBe(true)
        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
        expect(store.writes).toEqual([])
    })

    test('B6 a revoke removes one script and keeps the others; the last one removes the workspace map', async () => {
        await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)
        await approveScript('w1', 'bbbbbbbb', OTHER, AT)
        await approveScript('w2', 'aaaaaaaa', GOLDEN, AT)
        expect(await revokeScriptApproval('w1', 'aaaaaaaa')).toEqual({ ok: true })
        expect(JSON.parse(text()).approvals).toEqual({ w1: { bbbbbbbb: { hash: OTHER, at: AT } }, w2: { aaaaaaaa: { hash: GOLDEN, at: AT } } })
        await revokeScriptApproval('w1', 'bbbbbbbb')
        expect(Object.keys(JSON.parse(text()).approvals)).toEqual(['w2'])
        expect(await removeWorkspaceScriptApprovals('w2')).toBe(true)
        expect(text()).toBe(EMPTY_V1)
    })

    test('B6 the status names every state, a throwing read included', async () => {
        expect(await readScriptApprovalsStatus()).toBe('absent')
        put(GOLDEN_BYTES)
        expect(await readScriptApprovalsStatus()).toBe('ok')
        put(NEWER_BYTES)
        expect(await readScriptApprovalsStatus()).toBe('newer')
        for (const [, bytes] of CORRUPT) {
            put(bytes)
            expect(await readScriptApprovalsStatus()).toBe('corrupt')
        }
        store.failRead = () => new Error('read failed')
        expect(await readScriptApprovalsStatus()).toBe('read-failed')
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(false)
        expect(await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)).toEqual({ ok: false, reason: 'write-failed' })
        store.failRead = null
        const clearing = await clearScriptApprovalsForRestore()
        expect(await readScriptApprovalsStatus()).toBe('sealed')
        expect(clearing.ok).toBe(true)
    })

    test('B6 an id or hash out of shape is invalid and writes nothing', async () => {
        expect(await approveScript('', 'aaaaaaaa', GOLDEN, AT)).toEqual({ ok: false, reason: 'invalid' })
        expect(await approveScript('w1', 'AAAAAAAA', GOLDEN, AT)).toEqual({ ok: false, reason: 'invalid' })
        expect(await approveScript('w1', 'aaaaaaa', GOLDEN, AT)).toEqual({ ok: false, reason: 'invalid' })
        expect(await approveScript('w1', 'aaaaaaaa', 'abc', AT)).toEqual({ ok: false, reason: 'invalid' })
        expect(await approveScript('w1', 'aaaaaaaa', GOLDEN.toUpperCase(), AT)).toEqual({ ok: false, reason: 'invalid' })
        expect(await revokeScriptApproval('', 'aaaaaaaa')).toEqual({ ok: false, reason: 'invalid' })
        expect(await revokeScriptApproval('w1', 'zz')).toEqual({ ok: false, reason: 'invalid' })
        expect(await removeWorkspaceScriptApprovals('')).toBe(false)
        expect(store.writes).toEqual([])
    })

    test('B6 a workspace id __proto__ round-trips as an ordinary key', async () => {
        await approveScript('__proto__', 'aaaaaaaa', GOLDEN, AT)
        expect(Object.hasOwn(JSON.parse(text()).approvals, '__proto__')).toBe(true)
        expect(await lookupScriptApproval('__proto__', 'aaaaaaaa', GOLDEN)).toBe(true)
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(false)
    })

    test('B6 a seal that lands while a lookup is reading makes the lookup false', async () => {
        await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)
        let release: () => void = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        const inner = store.read.bind(store)
        store.read = async (key) => {
            const result = await inner(key)
            await held
            return result
        }
        const looking = lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)
        await new Promise(resolve => setTimeout(resolve, 0))
        const clearing = clearScriptApprovalsForRestore()
        release()
        expect(await looking).toBe(false)
        expect((await clearing).ok).toBe(true)
    })

    test('B6 a non-object workspace value makes the whole file corrupt: nothing is honoured or written, only the reset replaces it', async () => {
        put(E5_BYTES)
        const before = bytesOf()
        expect(await readScriptApprovalsStatus()).toBe('corrupt')
        expect(await lookupScriptApproval('w2', 'aaaaaaaa', GOLDEN)).toBe(false)
        expect(await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)).toEqual({ ok: false, reason: 'unreadable' })
        expect(await approveScript('w2', 'bbbbbbbb', OTHER, AT)).toEqual({ ok: false, reason: 'unreadable' })
        expect(await revokeScriptApproval('w2', 'aaaaaaaa')).toEqual({ ok: false, reason: 'unreadable' })
        expect(await removeWorkspaceScriptApprovals('w2')).toBe(false)
        expect(bytesOf()).toEqual(before)
        expect(await resetCorruptScriptApprovals()).toEqual({ ok: true })
        expect(text()).toBe(EMPTY_V1)
    })
})

describe('the restore clear', () => {
    test('B7 a seal set while an approval write is held back still voids that write, and the lookup is false at once', async () => {
        await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)
        let release: () => void = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        const inner = store.write.bind(store)
        let first = true
        store.write = async (key, bytes, condition) => {
            if (key === SCRIPT_APPROVALS_KEY && first) {
                first = false
                await held
            }
            return await inner(key, bytes, condition)
        }
        const approving = approveScript('w1', 'bbbbbbbb', OTHER, AT)
        await new Promise(resolve => setTimeout(resolve, 0))
        const clearing = clearScriptApprovalsForRestore()
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(false)
        release()
        expect(await approving).toEqual({ ok: true })
        const cleared = await clearing
        expect(cleared.ok).toBe(true)
        expect(text()).toBe(EMPTY_V1)
        if (cleared.ok) {
            cleared.release()
        }
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(false)
        expect(await lookupScriptApproval('w1', 'bbbbbbbb', OTHER)).toBe(false)
    })

    test.each([
        ['absent', null],
        ['an ok file', GOLDEN_BYTES],
        ['a v:2 file', NEWER_BYTES],
        ...CORRUPT.map(([name, bytes]): [string, Uint8Array] => [name, bytes]),
    ])('B7 over %s the clear writes the exact empty v1 file', async (_name, bytes) => {
        if (bytes !== null) {
            put(bytes)
        }
        const cleared = await clearScriptApprovalsForRestore()
        expect(cleared.ok).toBe(true)
        expect(text()).toBe(EMPTY_V1)
    })

    test('B7 an ok clear keeps the seal until release: lookups are false and writes are refused as sealed', async () => {
        await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)
        const cleared = await clearScriptApprovalsForRestore()
        if (!cleared.ok) {
            throw new Error('clear failed')
        }
        expect(await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)).toEqual({ ok: false, reason: 'sealed' })
        expect(await revokeScriptApproval('w1', 'aaaaaaaa')).toEqual({ ok: false, reason: 'sealed' })
        expect(await removeWorkspaceScriptApprovals('w1')).toBe(false)
        expect(await resetCorruptScriptApprovals()).toEqual({ ok: false, reason: 'sealed' })
        expect(text()).toBe(EMPTY_V1)
        cleared.release()
        expect(await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)).toEqual({ ok: true })
    })

    test('B7 a failing write returns its detail, releases the seal and never rejects', async () => {
        await approveScript('w1', 'aaaaaaaa', GOLDEN, AT)
        store.failWrite = (key) => (key === SCRIPT_APPROVALS_KEY ? new Error('disk full') : null)
        const cleared = await clearScriptApprovalsForRestore()
        expect(cleared).toEqual({ ok: false, detail: 'disk full' })
        store.failWrite = null
        expect(text()).toBe(GOLDEN_BYTES)
        expect(await lookupScriptApproval('w1', 'aaaaaaaa', GOLDEN)).toBe(true)
    })
})

describe('the corrupt reset', () => {
    test.each(CORRUPT)('B13 a corrupt file (%s) is replaced by the empty v1 file', async (_name, bytes) => {
        put(bytes)
        expect(await resetCorruptScriptApprovals()).toEqual({ ok: true })
        expect(text()).toBe(EMPTY_V1)
    })

    test('B13 a v:2 file is kept and reported newer', async () => {
        put(NEWER_BYTES)
        expect(await resetCorruptScriptApprovals()).toEqual({ ok: false, reason: 'newer' })
        expect(text()).toBe(NEWER_BYTES)
    })

    test('B13 an ok or absent file is not corrupt and is not written', async () => {
        expect(await resetCorruptScriptApprovals()).toEqual({ ok: false, reason: 'not-corrupt' })
        expect(store.files.has(SCRIPT_APPROVALS_KEY)).toBe(false)
        put(GOLDEN_BYTES)
        expect(await resetCorruptScriptApprovals()).toEqual({ ok: false, reason: 'not-corrupt' })
        expect(text()).toBe(GOLDEN_BYTES)
        expect(store.writes).toEqual([])
    })

    test('B13 a file that became ok between the status and the reset is not rewritten', async () => {
        put('{')
        expect(await readScriptApprovalsStatus()).toBe('corrupt')
        put(GOLDEN_BYTES)
        expect(await resetCorruptScriptApprovals()).toEqual({ ok: false, reason: 'not-corrupt' })
        expect(text()).toBe(GOLDEN_BYTES)
    })

    test('B13 a failing write reports write-failed', async () => {
        put('{')
        store.failWrite = (key) => (key === SCRIPT_APPROVALS_KEY ? new Error('disk full') : null)
        expect(await resetCorruptScriptApprovals()).toEqual({ ok: false, reason: 'write-failed' })
    })
})
