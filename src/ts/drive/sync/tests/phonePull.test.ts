// @vitest-environment node
/**
 * A phone takes a sync and uploads over it: its own wrapped settings unit stays when the settings are equal, and a PC
 * takes its upload with every key. The unlock step is a stand-in injected as a dependency. Made-up keys only.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { exportClosure } from 'src/ts/storage/store2/rtb/exportClosure'
import { id32ToText } from '../objectIds'
import { buildPortable } from '../portable'
import { clearLandedPageForTests } from '../pullCommit'
import { CrashError, editPreset, folderSnapshot, rootOf, syncedWorld, pullWorld, tipsInFolder, type RunWorld } from './syncNativeFake'
import {
    carriersOf, CONN_KEY, configOf, connectionOf, editConfig, fakePhone, MCP_KEY, phoneWithKeys, pullOnB, pullSnap, syncPhone,
    wrapAll,
} from './phoneWorld'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => { clearLandedPageForTests() })

/** Every unit whose text holds `needle`, by key. */
function holding(snapshot: Map<string, Uint8Array>, needle: string): string[] {
    return [...snapshot].filter(([, bytes]) => new TextDecoder().decode(bytes).includes(needle)).map(([key]) => key)
}

/** B changes a preset on top of what the folder holds and uploads it. */
async function pcChangesAPreset(world: RunWorld): Promise<string> {
    return await world.advanceB('from the PC')
}

describe('a phone takes a sync', () => {
    test('its next build has the folder\'s manifest id, and the next Sync says nothing changed', async () => {
        const world = await syncedWorld()
        const phone = fakePhone()
        await phoneWithKeys(world, phone)
        const root = rootOf(world.a, tipsInFolder(world)[0])
        const built = await buildPortable({ backend: world.a.backend, kId: world.a.kId, table: null, keys: phone.keys })
        expect(id32ToText(built.manifestOid)).toBe(root.manifest.oid)
        expect(await syncPhone(world, phone)).toBe('done:unchanged')
    })

    test('a PC takes the phone\'s upload and every connection and server key still works', async () => {
        const world = await syncedWorld()
        const phone = fakePhone()
        await phoneWithKeys(world, phone)
        // A settings edit, so that the upload seals the settings unit itself and reuses no object of the PC's.
        await editConfig(world.a.backend, f => { f.note = 'from the phone' })
        expect(await syncPhone(world, phone)).toBe('done:pushed')
        const uploaded = tipsInFolder(world)[0]
        await world.pushOnB(async b => {
            await pullOnB(world, uploaded)
            await editPreset(b.backend, 'from the PC again')
        })
        const { f } = await configOf(world.b.backend)
        const carriers = carriersOf(f)
        expect(carriers.find(carrier => carrier.id === 'conn-1')).toMatchObject({ key: CONN_KEY })
        expect(carriers.find(carrier => String(carrier.id).endsWith(':token'))).toMatchObject({ key: MCP_KEY })
        expect(carriers.filter(carrier => carrier.keyWrapped !== undefined)).toEqual([])
    })

    test('equal settings keep the phone\'s own wrapped unit, with no plain key written and a dead envelope kept', async () => {
        const world = await syncedWorld()
        const phone = fakePhone()
        await world.pushOnB(async b => {
            await editConfig(b.backend, f => {
                f.connections = [connectionOf('conn-1', CONN_KEY), connectionOf('conn-2', '')]
            })
        })
        expect(await syncPhone(world, phone)).toBe('done:pulled')
        await wrapAll(world.a.backend, phone)
        await editConfig(world.a.backend, f => { f.connections![1].keyWrapped = 'DEAD-ENVELOPE' })
        const snapId = await pcChangesAPreset(world)
        const before = await configOf(world.a.backend)
        const unitsBefore = world.a.backend.snapshot()

        const result = await pullSnap(world, snapId, { phone: phone.phone })
        expect(result.kind).toBe('pulled')

        const after = await configOf(world.a.backend)
        expect(after.ref).toEqual(before.stored)
        expect(after.ref).toEqual(after.stored)
        const written = new Map([...world.a.backend.snapshot()].filter(([key]) => !unitsBefore.has(key)))
        expect(holding(written, CONN_KEY)).toEqual([])
        expect(after.f.connections![1].keyWrapped).toBe('DEAD-ENVELOPE')
        await expect(exportClosure(world.a.backend, { onUnits: async () => {} })).resolves.toBeDefined()
    })

    test('a vault that gives no answer stops the pull before it begins', async () => {
        const world = await pullWorld()
        const phone = fakePhone()
        const snapId = await world.pushOnB(async b => { await editPreset(b.backend, 'from the PC') })
        await editConfig(world.a.backend, f => { f.connections = [connectionOf('conn-1', '', { keyWrapped: 'ENVELOPE-local' })] })
        phone.vault.set('ENVELOPE-local', CONN_KEY)
        phone.locked = true
        const before = folderSnapshot(world)
        const result = await pullSnap(world, snapId, { phone: phone.phone })
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'keys-locked' } })
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('a vault that gives no answer stops recovery with the record unchanged, and the next run lands the pull', async () => {
        const world = await pullWorld()
        const phone = fakePhone()
        const snapId = await world.pushOnB(async b => {
            await editConfig(b.backend, f => { f.connections = [connectionOf('conn-1', CONN_KEY)] })
        })
        world.native.crashAt('before:pullLanded')
        await pullSnap(world, snapId, { phone: phone.phone }).catch((error: unknown) => {
            if (!(error instanceof CrashError)) {
                throw error
            }
        })
        expect(world.native.record?.pending).toMatchObject({ kind: 'pull', committing: true })
        world.native.restart()
        clearLandedPageForTests()
        await wrapAll(world.a.backend, phone)

        phone.locked = true
        const record = structuredClone(world.native.record)
        expect(await world.recover({ phone: phone.phone })).toMatchObject({ kind: 'stopped', stop: { code: 'keys-locked' } })
        expect(world.native.record).toEqual(record)

        phone.locked = false
        clearLandedPageForTests()
        expect((await world.recover({ phone: phone.phone })).kind).toBe('pulled')
        expect(world.native.record?.base).toMatchObject({ snapId })
        expect(world.native.record?.pending).toBeNull()
    })

    test('a vault that locks after the commit does not hold up the finish of the pull (guard)', async () => {
        const world = await syncedWorld()
        const phone = fakePhone()
        await phoneWithKeys(world, phone)
        const snapId = await pcChangesAPreset(world)
        const onCall = world.native.onCall
        world.native.onCall = name => {
            onCall?.(name)
            if (name === 'pullLanded') {
                phone.locked = true
            }
        }
        const result = await pullSnap(world, snapId, { phone: phone.phone })
        expect(phone.locked).toBe(true)
        expect(result.kind).toBe('pulled')
        expect(world.native.record?.base).toMatchObject({ snapId })
    })
})
