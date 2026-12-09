/**
 * The approvals view (`readScriptApprovalsForWorkspace`): what the stored file approves for one workspace, for display. It is
 * ordered after every approvals write queued before it, never puts a step on the write chain, and answers `sealed` without a
 * read. Approvals come from the real `approveScript`; raw bytes are used only for what this build cannot write (a newer or
 * damaged file, entries with an extra key or a non-string hash).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore, StoreCondition } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))

import {
    approveScript,
    clearScriptApprovalsForRestore,
    readScriptApprovalsForWorkspace,
    resetScriptApprovalsForTests,
    revokeScriptApproval,
    SCRIPT_APPROVALS_KEY,
} from '../scriptApprovals'

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)

let store: MemoryByteStore

type Deferred = { promise: Promise<void>, release: () => void }
function deferred(): Deferred {
    let release = (): void => { }
    const promise = new Promise<void>((resolve) => { release = resolve })
    return { promise, release }
}

const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const approvalReads = (): number => store.reads.filter((key) => key === SCRIPT_APPROVALS_KEY).length
const put = (text: string): void => { store.files.set(SCRIPT_APPROVALS_KEY, new TextEncoder().encode(text)) }
const text = (): string => new TextDecoder().decode(store.files.get(SCRIPT_APPROVALS_KEY))

/** Holds the next approvals write (or read) of the store until released; other keys pass. */
function holdWrite(): Deferred {
    const gate = deferred()
    const original = store.write.bind(store)
    store.write = async (key: string, bytes: Uint8Array, condition: StoreCondition) => {
        if (key === SCRIPT_APPROVALS_KEY) {
            await gate.promise
        }
        return await original(key, bytes, condition)
    }
    return gate
}

function holdRead(): { gate: Deferred, entered: () => number } {
    const gate = deferred()
    let entered = 0
    const original = store.read.bind(store)
    store.read = async (key: string) => {
        if (key === SCRIPT_APPROVALS_KEY) {
            entered++
            await gate.promise
        }
        return await original(key)
    }
    return { gate, entered: () => entered }
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetScriptApprovalsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('what the view reports', () => {
    test('V1 no file is absent with no hashes', async () => {
        const view = await readScriptApprovalsForWorkspace('w')

        expect(view.status).toBe('absent')
        expect(view.hashes.size).toBe(0)
    })

    test('V2 the approvals of the asked workspace only', async () => {
        await approveScript('w', 'aaaaaaaa', HASH_A, 1)
        await approveScript('w', 'bbbbbbbb', HASH_B, 1)
        await approveScript('x', 'cccccccc', HASH_A, 1)

        const view = await readScriptApprovalsForWorkspace('w')

        expect(view.status).toBe('ok')
        expect([...view.hashes]).toEqual([['aaaaaaaa', HASH_A], ['bbbbbbbb', HASH_B]])
    })

    test('V3 an entry with an extra key and one with a numeric hash are not honoured', async () => {
        await approveScript('w', 'aaaaaaaa', HASH_A, 1)
        const file = JSON.parse(text()) as { approvals: Record<string, Record<string, unknown>> }
        file.approvals.w.bbbbbbbb = { hash: HASH_B, at: 1, extra: true }
        file.approvals.w.cccccccc = { hash: 5, at: 1 }
        put(JSON.stringify(file))

        const view = await readScriptApprovalsForWorkspace('w')

        expect(view.status).toBe('ok')
        expect([...view.hashes.keys()]).toEqual(['aaaaaaaa'])
    })

    test.each([
        ['a newer file', '{"v":2,"approvals":{}}', 'newer'],
        ['a damaged file', '{', 'corrupt'],
    ])('V4 %s gives its status, no hashes and leaves the bytes', async (_label, bytes, status) => {
        put(bytes)

        const view = await readScriptApprovalsForWorkspace('w')

        expect(view.status).toBe(status)
        expect(view.hashes.size).toBe(0)
        expect(text()).toBe(bytes)
        expect(store.writes).toEqual([])
    })

    test('V5 a throwing read gives read-failed and does not reject', async () => {
        store.failRead = (key) => key === SCRIPT_APPROVALS_KEY ? new Error('read failed') : null

        const view = await readScriptApprovalsForWorkspace('w')

        expect(view.status).toBe('read-failed')
        expect(view.hashes.size).toBe(0)
    })

    test('V6 a held restore seal answers sealed with no read, and the call settles', async () => {
        store.write = async () => await new Promise<never>(() => { })
        void clearScriptApprovalsForRestore()
        const before = approvalReads()

        const view = await readScriptApprovalsForWorkspace('w')

        expect(view.status).toBe('sealed')
        expect(approvalReads()).toBe(before)
    })

    test('V7 one call makes exactly one read', async () => {
        await approveScript('w', 'aaaaaaaa', HASH_A, 1)
        const before = approvalReads()

        await readScriptApprovalsForWorkspace('w')

        expect(approvalReads() - before).toBe(1)
    })
})

describe('ordering against the write chain', () => {
    test('V8 the view waits for a queued revoke and then shows the file without the approval', async () => {
        await approveScript('w', 'aaaaaaaa', HASH_A, 1)
        const write = holdWrite()
        const readsBefore = approvalReads()
        void revokeScriptApproval('w', 'aaaaaaaa')
        let settled = false
        const view = readScriptApprovalsForWorkspace('w').then((result) => { settled = true; return result })

        await vi.waitFor(() => expect(approvalReads()).toBeGreaterThan(readsBefore))
        await macrotask()
        expect(settled).toBe(false)
        write.release()
        const result = await view

        expect(result.status).toBe('ok')
        expect(result.hashes.has('aaaaaaaa')).toBe(false)
    })

    test('V9 a restore that starts while the view reads makes it answer sealed with no hashes', async () => {
        await approveScript('w', 'aaaaaaaa', HASH_A, 1)
        const read = holdRead()
        const view = readScriptApprovalsForWorkspace('w')
        await vi.waitFor(() => expect(read.entered()).toBe(1))

        const clear = clearScriptApprovalsForRestore()
        read.gate.release()
        const result = await view
        await clear

        expect(result.status).toBe('sealed')
        expect(result.hashes.size).toBe(0)
    })
})
