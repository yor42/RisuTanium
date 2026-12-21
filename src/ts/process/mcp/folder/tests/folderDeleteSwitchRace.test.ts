/**
 * Requests that overlap on the delete switch (#2465): an off or a restore reset that starts while a turn-on is in flight wins,
 * whatever step of the turn-on it lands in. REAL: the switch module and the grants store (with its restore clear) over one
 * in-memory byte store; each "page" is a fresh copy of the modules. (RR) = regression reproducer.
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('../../toolAudit', () => ({ appendAudit: () => { } }))

const SWITCH = 'consent/folder-delete-switch.json'
const GRANTS = 'consent/workspace-tool-grants.json'
const ON = /^{"v":1,"on":true,"epoch":"[0-9a-f]{32}"}$/
const OLD_EPOCH = 'c'.repeat(32)
const OFF = '{"v":1,"on":false}'
const ROOT = 'a'.repeat(64)
const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)

type Page = typeof import('../folderDeleteSwitch') & { grants: typeof import('../../toolGrants') }

async function page(): Promise<Page> {
    vi.resetModules()
    const grants = await import('../../toolGrants')
    return { ...(await import('../folderDeleteSwitch')), grants }
}

/** Holds the first call of `store.read` or `store.write` for `key` until the returned `release()`; `reached` settles when it is held. */
function hold(store: MemoryByteStore, op: 'read' | 'write', key: string): { reached: Promise<void>, release: () => void } {
    let release = () => { }
    let reach = () => { }
    const gate = new Promise<void>((resolve) => { release = resolve })
    const reached = new Promise<void>((resolve) => { reach = resolve })
    let taken = false
    if (op === 'read') {
        const read = store.read.bind(store)
        store.read = async (k) => {
            if (k === key && !taken) {
                taken = true
                reach()
                await gate
            }
            return await read(k)
        }
    } else {
        const write = store.write.bind(store)
        store.write = async (k, bytes, condition) => {
            if (k === key && !taken) {
                taken = true
                reach()
                await gate
            }
            return await write(k, bytes, condition)
        }
    }
    return { reached, release }
}

let store: MemoryByteStore

// The first copy of the modules is slow to load; the tests below only wait on each other.
vi.setConfig({ testTimeout: 90000 })
beforeAll(async () => { await page() }, 120000)

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('Q3 a fast double toggle', () => {
    test('(RR) on then off without waiting ends off, stored and read, and the on reports that it did not hold', async () => {
        const a = await page()
        const stored: string[] = []
        const write = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            if (key === SWITCH) {
                stored.push(text(bytes))
            }
            return await write(key, bytes, condition)
        }

        const [turnedOn, turnedOff] = await Promise.all([a.setFolderDeleteSwitch(true), a.setFolderDeleteSwitch(false)])

        expect(turnedOff).toBe(true)
        expect(turnedOn).toBe(false)
        // The on that lost the race never wrote, not even for a moment.
        expect(stored).toEqual([OFF])
        expect(text(store.files.get(SWITCH))).toBe(OFF)
        expect(await a.readFolderDeleteSwitch()).toBeNull()
    })

    test('(CG) off then on without waiting ends on', async () => {
        const a = await page()

        const [turnedOff, turnedOn] = await Promise.all([a.setFolderDeleteSwitch(false), a.setFolderDeleteSwitch(true)])

        expect(turnedOff).toBe(true)
        expect(turnedOn).toBe(true)
        expect(text(store.files.get(SWITCH))).toMatch(ON)
        expect(await a.readFolderDeleteSwitch()).not.toBeNull()
    })
})

describe('Q6 a restore that lands in a turn-on', () => {
    test('(RR) a restore during the cleanup of the saved rows leaves the switch off, though the turn-on had held', async () => {
        const a = await page()
        // The grants store is loaded first, so the held read is the removal's own and not the restore's.
        await a.grants.listToolGrants()
        const removal = hold(store, 'read', GRANTS)
        const turningOn = a.setFolderDeleteSwitch(true)
        await removal.reached

        const restore = await a.grants.clearToolGrantsForRestore()
        removal.release()

        expect(restore.ok).toBe(true)
        expect(await turningOn).toBe(true)
        expect(text(store.files.get(SWITCH))).toBe(OFF)
        expect(await a.readFolderDeleteSwitch()).toBeNull()
    })

    test('(RR) while the on is being written', async () => {
        const a = await page()
        const writing = hold(store, 'write', SWITCH)
        const turningOn = a.setFolderDeleteSwitch(true)
        await writing.reached

        const restoring = a.grants.clearToolGrantsForRestore()
        // The reset is queued behind the write in flight: nothing of the switch is stored until that write is released.
        await new Promise((done) => setTimeout(done, 30))
        expect(store.files.has(SWITCH)).toBe(false)
        writing.release()
        const restore = await restoring

        expect(restore.ok).toBe(true)
        expect(await turningOn).toBe(false)
        expect(text(store.files.get(SWITCH))).toBe(OFF)
        expect(await a.readFolderDeleteSwitch()).toBeNull()
    })
})

describe('an off that lands in a turn-on', () => {
    test('(RR) during the cleanup of the saved rows the turn-on had held and the off still wins', async () => {
        const a = await page()
        await a.grants.addFolderTierGrant('ws1', ROOT, 'folder-delete', OLD_EPOCH)
        const removal = hold(store, 'read', GRANTS)
        const stored: string[] = []
        const write = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            if (key === SWITCH) {
                stored.push(text(bytes))
            }
            return await write(key, bytes, condition)
        }
        const turningOn = a.setFolderDeleteSwitch(true)
        await removal.reached

        const turningOff = a.setFolderDeleteSwitch(false)
        removal.release()

        expect(await turningOff).toBe(true)
        expect(await turningOn).toBe(true)
        expect(stored).toHaveLength(2)
        expect(stored[0]).toMatch(ON)
        expect(stored[1]).toBe(OFF)
        expect(text(store.files.get(SWITCH))).toBe(OFF)
        expect(await a.readFolderDeleteSwitch()).toBeNull()
    })

    test('(RR) while the on is being written', async () => {
        const a = await page()
        const writing = hold(store, 'write', SWITCH)
        const turningOn = a.setFolderDeleteSwitch(true)
        await writing.reached

        const turningOff = a.setFolderDeleteSwitch(false)
        // The off is queued behind the write in flight, so it is the last write and not an overlapping one.
        await new Promise((done) => setTimeout(done, 30))
        expect(store.files.has(SWITCH)).toBe(false)
        writing.release()

        expect(await turningOff).toBe(true)
        expect(await turningOn).toBe(false)
        expect(text(store.files.get(SWITCH))).toBe(OFF)
        expect(await a.readFolderDeleteSwitch()).toBeNull()
    })

    test('(CG) a turn-on after the off has settled still works', async () => {
        const a = await page()
        await a.setFolderDeleteSwitch(false)

        expect(await a.setFolderDeleteSwitch(true)).toBe(true)
        expect(text(store.files.get(SWITCH))).toMatch(ON)
        expect(await a.readFolderDeleteSwitch()).not.toBeNull()
    })

    test('(RR) a turn-on holds although the old rows cannot be removed, and the old row covers nothing under the new epoch', async () => {
        const a = await page()
        await a.grants.addFolderTierGrant('ws1', ROOT, 'folder-delete', OLD_EPOCH)
        const write = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            if (key === GRANTS) {
                throw new Error('disk full')
            }
            return await write(key, bytes, condition)
        }

        expect(await a.setFolderDeleteSwitch(true)).toBe(true)

        const epoch = await a.readFolderDeleteSwitch()
        expect(epoch).not.toBeNull()
        expect(await a.grants.lookupFolderTierGrant('ws1', ROOT, 'folder-delete', epoch ?? undefined)).toBe('stale')
    })
})

describe('the restore reset does not wait on anything a user answers', () => {
    test('(CG) a restore finishes while a turn-on waits for the grants store', async () => {
        const a = await page()
        // The grants store is loaded first, so the held read is the removal's own and not the restore's.
        await a.grants.listToolGrants()
        const removal = hold(store, 'read', GRANTS)
        const turningOn = a.setFolderDeleteSwitch(true)
        await removal.reached

        const restore = await a.grants.clearToolGrantsForRestore({ onFailure: 'keep-sealed' })

        expect(restore.ok).toBe(true)
        removal.release()
        await turningOn
    })
})
