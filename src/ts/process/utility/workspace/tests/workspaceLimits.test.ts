/**
 * The device-local limits of the in-app workspaces: starting values, ranges, the phone maximum, what an unreadable file
 * or a failed read does, and how a change that cannot be stored holds. The byte store is the in-memory test store.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { nodeCreatableViolation, tauriCreatableViolation } from 'src/ts/storage/store/keyRules'
import { createMemoryByteStore } from '../../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, phone: false, ios: false, failRead: false, failWrite: false, slowRead: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('src/ts/platform', () => ({ get isMobile() { return h.phone }, isIOS: () => h.ios }))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async (): Promise<ByteStore> => {
        const store = h.store!
        return {
            ...store,
            read: async (key) => {
                if (h.failRead) {
                    throw new Error('read failed')
                }
                const result = await store.read(key)
                if (h.slowRead) {
                    await new Promise(resolve => setTimeout(resolve, 50))
                }
                return result
            },
            write: async (key, bytes, mode) => {
                if (h.failWrite) {
                    throw new Error('write failed')
                }
                return await store.write(key, bytes, mode)
            },
        }
    },
}))

import {
    WORKSPACE_LIMITS_KEY, WORKSPACE_PHONE_MAX_MIB, readWorkspaceLimits, readWorkspaceLimitState, resetWorkspaceLimitsForTests, setWorkspaceLimit,
} from '../workspaceLimits'
import { WORKSPACE_LIMITS } from '../workspaceModel.svelte'

const MIB = 1024 * 1024
const START = { fileMiB: 1, workspaceMiB: 25, workspaceFiles: 500, totalMiB: 100 }
const HIGHEST = { fileMiB: 16, workspaceMiB: 1000, workspaceFiles: 10000, totalMiB: 1000 }

const encode = (value: unknown) => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value))

async function put(value: unknown): Promise<void> {
    await h.store!.write(WORKSPACE_LIMITS_KEY, encode(value), 'unconditional')
}

async function stored(): Promise<unknown> {
    const { bytes } = await h.store!.read(WORKSPACE_LIMITS_KEY)
    return bytes === null ? null : JSON.parse(new TextDecoder().decode(bytes))
}

const values = async () => (await readWorkspaceLimitState()).values

beforeEach(() => {
    resetWorkspaceLimitsForTests()
    h.store = createMemoryByteStore()
    h.phone = false
    h.ios = false
    h.failRead = false
    h.failWrite = false
    h.slowRead = false
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('the stored limits', () => {
    test('the key is creatable on every store, and nothing stored gives the starting values', async () => {
        expect(tauriCreatableViolation(WORKSPACE_LIMITS_KEY)).toBeNull()
        expect(nodeCreatableViolation(WORKSPACE_LIMITS_KEY)).toBeNull()
        expect(await readWorkspaceLimits()).toEqual(WORKSPACE_LIMITS)
        expect(await readWorkspaceLimitState()).toEqual({ values: START, held: [], max: HIGHEST })
    })

    test('the highest values are taken and one more, zero and fractions are refused', async () => {
        for (const [key, max] of Object.entries(HIGHEST) as [keyof typeof HIGHEST, number][]) {
            for (const bad of [max + 1, 0, 1.5, Number.NaN]) {
                expect(await setWorkspaceLimit(key, bad)).toEqual({ ok: false })
            }
            expect(await setWorkspaceLimit(key, max)).toEqual({ ok: true, persisted: true })
        }
        expect(await readWorkspaceLimits()).toEqual({ fileBytes: 16 * MIB, workspaceBytes: 1000 * MIB, workspaceFiles: 10000, totalBytes: 1000 * MIB })
    })

    test('a missing or out-of-range stored value gives its starting value', async () => {
        await put({ v: 1, fileMiB: 17, workspaceMiB: '9', workspaceFiles: 700 })
        expect(await values()).toEqual({ ...START, workspaceFiles: 700 })
    })

    test('two changes made back to back both survive', async () => {
        // The modules are loaded first and the reads are slow, so both changes would read the same old file if the second did
        // not wait for the first.
        await values()
        h.slowRead = true
        await Promise.all([setWorkspaceLimit('fileMiB', 4), setWorkspaceLimit('totalMiB', 300)])
        expect(await values()).toEqual({ ...START, fileMiB: 4, totalMiB: 300 })
    })
})

describe('the phone maximum', () => {
    test.each([['a phone', true, false], ['iOS', false, true]])('%s reads higher values lowered and refuses them', async (_name, phone, ios) => {
        h.phone = phone
        h.ios = ios
        await put({ v: 1, workspaceMiB: 800, totalMiB: 900, fileMiB: 8, workspaceFiles: 9000 })
        const state = await readWorkspaceLimitState()
        expect(state.values).toEqual({ fileMiB: 8, workspaceMiB: WORKSPACE_PHONE_MAX_MIB, workspaceFiles: 9000, totalMiB: WORKSPACE_PHONE_MAX_MIB })
        expect(state.max).toEqual({ ...HIGHEST, workspaceMiB: WORKSPACE_PHONE_MAX_MIB, totalMiB: WORKSPACE_PHONE_MAX_MIB })
        expect(await setWorkspaceLimit('totalMiB', WORKSPACE_PHONE_MAX_MIB + 1)).toEqual({ ok: false })
    })

    test('a change on a phone keeps the higher stored values and unknown keys of another device', async () => {
        h.phone = true
        await put({ v: 1, workspaceMiB: 800, totalMiB: 900, later: 'kept' })
        expect(await setWorkspaceLimit('fileMiB', 2)).toEqual({ ok: true, persisted: true })
        expect(await stored()).toEqual({ v: 1, workspaceMiB: 800, totalMiB: 900, later: 'kept', fileMiB: 2 })
        h.phone = false
        expect(await values()).toEqual({ ...START, fileMiB: 2, workspaceMiB: 800, totalMiB: 900 })
    })
})

describe('a failed read or write', () => {
    test('a failed read uses the last values read and tries again', async () => {
        h.failRead = true
        expect(await values()).toEqual(START)
        h.failRead = false
        await put({ v: 1, totalMiB: 300 })
        expect((await values()).totalMiB).toBe(300)
        h.failRead = true
        expect((await values()).totalMiB).toBe(300)
        h.failRead = false
        await put({ v: 1, totalMiB: 400 })
        expect((await values()).totalMiB).toBe(400)
    })

    /** After a change to the total could not be stored: what a later successful read, and later changes, do. */
    async function expectHeld(before: Uint8Array | null): Promise<void> {
        expect((await h.store!.read(WORKSPACE_LIMITS_KEY)).bytes).toEqual(before)
        const state = await readWorkspaceLimitState()
        expect(state.values.totalMiB).toBe(500)
        expect(state.held).toEqual(['totalMiB'])
    }

    test('a change while the read fails holds for its key only, and the next change stores only itself', async () => {
        await put({ v: 1, fileMiB: 3, totalMiB: 200 })
        const before = (await h.store!.read(WORKSPACE_LIMITS_KEY)).bytes
        h.failRead = true
        expect(await setWorkspaceLimit('totalMiB', 500)).toEqual({ ok: true, persisted: false })
        h.failRead = false
        await expectHeld(before)
        expect(await values()).toEqual({ ...START, fileMiB: 3, totalMiB: 500 })

        expect(await setWorkspaceLimit('workspaceFiles', 700)).toEqual({ ok: true, persisted: true })
        expect(await stored()).toEqual({ v: 1, fileMiB: 3, totalMiB: 200, workspaceFiles: 700 })
        expect((await values()).totalMiB).toBe(500)

        expect(await setWorkspaceLimit('totalMiB', 600)).toEqual({ ok: true, persisted: true })
        expect(await stored()).toMatchObject({ totalMiB: 600 })
        const after = await readWorkspaceLimitState()
        expect(after.values.totalMiB).toBe(600)
        expect(after.held).toEqual([])
    })

    test('a change whose write fails holds the same way', async () => {
        await put({ v: 1, totalMiB: 200 })
        const before = (await h.store!.read(WORKSPACE_LIMITS_KEY)).bytes
        h.failWrite = true
        expect(await setWorkspaceLimit('totalMiB', 500)).toEqual({ ok: true, persisted: false })
        h.failWrite = false
        await expectHeld(before)
    })

    test.each([['not json'], [{ v: 2, totalMiB: 5 }]])('a file this build cannot read is never overwritten: %s', async (content) => {
        await put(content)
        const before = (await h.store!.read(WORKSPACE_LIMITS_KEY)).bytes
        expect(await setWorkspaceLimit('totalMiB', 500)).toEqual({ ok: true, persisted: false })
        await expectHeld(before)
        expect(await setWorkspaceLimit('fileMiB', 2)).toEqual({ ok: true, persisted: false })
        expect((await h.store!.read(WORKSPACE_LIMITS_KEY)).bytes).toEqual(before)
    })
})
