/**
 * T3: the schedule state file over a byte-store fake. The page's store module is replaced by a controllable one, so the
 * unavailable-store and other-selection-failure branches can be reached. The mutants "the clear writes when the file is absent",
 * "a read throw is treated as absent", "a readable clear writes an empty v1", "a replace drops remind", "ok:false keeps the
 * seal", "an unavailable store fails the clear", "an arm write without the in-step seal check" and "an arm write on Node" turn
 * these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'

const rig = vi.hoisted(() => ({
    store: null as unknown,
    kind: 'tauri' as 'tauri' | 'node',
    selection: 'store' as 'store' | 'unavailable' | 'broken',
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => {
            if (rig.selection === 'unavailable') {
                throw new AppStoreUnavailableError('no store')
            }
            if (rig.selection === 'broken') {
                throw new Error('selection failed')
            }
            return rig.store as ByteStore
        },
        getAppStoreKind: async () => rig.kind,
    }
})

import { makeArm } from '../scheduleArmHash'
import {
    SCHEDULE_STATE_KEY, armAuthOf, clearScheduleArmsForRestore, patchScheduleState, readScheduleArms, resetScheduleStateForTests, scheduleStateSealed,
    updateScheduleState, writeScheduleArm,
} from '../scheduleState'

let store: MemoryByteStore
const enc = (text: string) => new TextEncoder().encode(text)
const dec = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes))
const parsed = () => JSON.parse(dec(store.files.get(SCHEDULE_STATE_KEY)) ?? 'null') as Record<string, unknown>
const put = (text: string | Uint8Array) => store.files.set(SCHEDULE_STATE_KEY, typeof text === 'string' ? enc(text) : text)
const ARM = { hv: 1 as const, hash: 'h1', at: 7 }

beforeEach(() => {
    store = createMemoryByteStore()
    rig.store = store
    rig.kind = 'tauri'
    rig.selection = 'store'
    resetScheduleStateForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

describe('clearScheduleArmsForRestore', () => {
    test('an absent file is not created: ok, zero writes, and the seal stays until release', async () => {
        const result = await clearScheduleArmsForRestore()
        expect(result.ok).toBe(true)
        expect(store.writes).toEqual([])
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
        expect(scheduleStateSealed()).toBe(true)
        if (result.ok) {
            result.release()
        }
        expect(scheduleStateSealed()).toBe(false)
    })

    test('a read that throws is a failure, never an absent file, and releases the seal', async () => {
        store.failRead = () => new Error('disk')
        const result = await clearScheduleArmsForRestore()
        expect(result).toMatchObject({ ok: false, detail: 'disk' })
        expect(store.writes).toEqual([])
        expect(scheduleStateSealed()).toBe(false)
    })

    test('an unavailable store holds no arms: ok, nothing read or written', async () => {
        rig.selection = 'unavailable'
        expect((await clearScheduleArmsForRestore()).ok).toBe(true)
        expect(store.reads).toEqual([])
        expect(store.writes).toEqual([])
    })

    test('another selection failure fails the clear and releases the seal', async () => {
        rig.selection = 'broken'
        expect(await clearScheduleArmsForRestore()).toMatchObject({ ok: false, detail: 'selection failed' })
        expect(scheduleStateSealed()).toBe(false)
    })

    test('a readable file keeps everything but arms, nested unknown members included, and a __proto__ id goes', async () => {
        put('{"v":1,"arms":{"a":{"hv":1,"hash":"h","at":1},"__proto__":{"hv":1,"hash":"p","at":2}},'
            + '"ledger":{"s":[1,{"deep":{"x":null}}]},"day":"d","caps":{"n":3},"remind":{"k":[1]},"future":{"a":{"b":[true]}}}')
        const result = await clearScheduleArmsForRestore()
        expect(result.ok).toBe(true)
        expect(parsed()).toEqual({
            v: 1, arms: {}, ledger: { s: [1, { deep: { x: null } }] }, day: 'd', caps: { n: 3 }, remind: { k: [1] }, future: { a: { b: [true] } },
        })
        expect(Object.keys(parsed().arms as object)).toEqual([])
        expect(store.writes).toEqual([SCHEDULE_STATE_KEY])
    })

    test('a readable file without arms gets an empty arms map and keeps the rest', async () => {
        put('{"v":1,"ledger":{"a":1}}')
        await clearScheduleArmsForRestore()
        expect(parsed()).toEqual({ v: 1, arms: {}, ledger: { a: 1 } })
    })

    test.each<[string, string | Uint8Array]>([
        ['bytes that are not UTF-8', Uint8Array.from([0xff, 0xfe, 0x7b])],
        ['text that is not JSON', 'not json'],
        ['an array', '[1]'],
        ['a newer v', '{"v":2,"arms":{"a":{"hv":1,"hash":"h","at":1}},"ledger":{}}'],
        ['an arms member that is not an object', '{"v":1,"arms":[1]}'],
    ])('%s is replaced by an empty v1', async (_name, bytes) => {
        put(bytes)
        const result = await clearScheduleArmsForRestore()
        expect(result.ok).toBe(true)
        expect(parsed()).toEqual({ v: 1, arms: {} })
    })

    test('an unreadable file that holds a plain-object remind keeps it; a remind of another kind is dropped', async () => {
        put('{"v":2,"remind":{"due":[1,2]},"arms":{}}')
        await clearScheduleArmsForRestore()
        expect(parsed()).toEqual({ v: 1, arms: {}, remind: { due: [1, 2] } })
        put('{"v":2,"remind":[1]}')
        await clearScheduleArmsForRestore()
        expect(parsed()).toEqual({ v: 1, arms: {} })
        put('{"v":2,"remind":"x"}')
        await clearScheduleArmsForRestore()
        expect(parsed()).toEqual({ v: 1, arms: {} })
    })

    test('a write that throws fails the clear, leaves the bytes and releases the seal', async () => {
        put('{"v":1,"arms":{"a":{"hv":1,"hash":"h","at":1}}}')
        const before = dec(store.files.get(SCHEDULE_STATE_KEY))
        store.failWrite = () => new Error('full')
        expect(await clearScheduleArmsForRestore()).toMatchObject({ ok: false, detail: 'full' })
        expect(dec(store.files.get(SCHEDULE_STATE_KEY))).toBe(before)
        expect(scheduleStateSealed()).toBe(false)
    })

    test('a write answered with flushed:false counts as written, with a warning', async () => {
        put('{"v":1,"arms":{"a":{"hv":1,"hash":"h","at":1}}}')
        const write = store.write.bind(store)
        store.write = async (key, bytes, condition) => ({ ...(await write(key, bytes, condition)), flushed: false })
        const result = await clearScheduleArmsForRestore()
        expect(result.ok).toBe(true)
        expect(parsed()).toEqual({ v: 1, arms: {} })
        expect(console.warn).toHaveBeenCalled()
        expect(scheduleStateSealed()).toBe(true)
    })

    test('a failed clear does not poison the next: the chain goes on', async () => {
        store.failRead = () => new Error('disk')
        await clearScheduleArmsForRestore()
        store.failRead = null
        expect((await clearScheduleArmsForRestore()).ok).toBe(true)
    })
})

describe('writeScheduleArm', () => {
    test('creates the file from nothing and adds, replaces and removes arms while keeping every other member', async () => {
        expect(await writeScheduleArm('a', ARM)).toEqual({ ok: true })
        expect(parsed()).toEqual({ v: 1, arms: { a: ARM } })
        put('{"v":1,"arms":{"a":{"hv":1,"hash":"h","at":1},"odd":5},"ledger":{"x":[1]},"future":{"a":1}}')
        expect(await writeScheduleArm('b', ARM)).toEqual({ ok: true })
        expect(parsed()).toEqual({
            v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 }, odd: 5, b: ARM }, ledger: { x: [1] }, future: { a: 1 },
        })
        expect(await writeScheduleArm('a', null)).toEqual({ ok: true })
        expect(Object.keys(parsed().arms as object)).toEqual(['odd', 'b'])
        expect(parsed().ledger).toEqual({ x: [1] })
    })

    test('an id of __proto__ is an ordinary key', async () => {
        await writeScheduleArm('__proto__', ARM)
        expect(Object.keys(JSON.parse(dec(store.files.get(SCHEDULE_STATE_KEY)) ?? '{}').arms)).toEqual(['__proto__'])
        const read = await readScheduleArms()
        expect(read.arms.get('__proto__')).toEqual(ARM)
    })

    test('an unreadable file is refused and its bytes stay', async () => {
        for (const bytes of ['not json', '{"v":2,"arms":{}}', '[]', '{"v":1,"arms":3}']) {
            put(bytes)
            expect(await writeScheduleArm('a', ARM)).toEqual({ ok: false, reason: 'unreadable' })
            expect(dec(store.files.get(SCHEDULE_STATE_KEY))).toBe(bytes)
        }
        expect(store.writes).toEqual([])
    })

    test('is refused while sealed and accepted again after the release', async () => {
        const first = await clearScheduleArmsForRestore()
        expect(await writeScheduleArm('a', ARM)).toEqual({ ok: false, reason: 'sealed' })
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
        if (first.ok) {
            first.release()
        }
        expect(await writeScheduleArm('a', ARM)).toEqual({ ok: true })
    })

    test('a seal set after the write was queued still refuses it, in the write\'s own step', async () => {
        let open = () => { }
        const gate = new Promise<void>((resolve) => { open = resolve })
        const read = store.read.bind(store)
        store.read = async (key) => { await gate; return await read(key) }
        const first = readScheduleArms()
        const queued = writeScheduleArm('a', ARM)
        const clear = clearScheduleArmsForRestore()
        open()
        await first
        expect(await queued).toEqual({ ok: false, reason: 'sealed' })
        expect((await clear).ok).toBe(true)
    })

    test('writes nothing on the Node store', async () => {
        rig.kind = 'node'
        expect(await writeScheduleArm('a', ARM)).toEqual({ ok: false, reason: 'unsupported' })
        expect(store.writes).toEqual([])
    })

    test('a failing store answers failed, never a rejection', async () => {
        store.failWrite = () => new Error('full')
        expect(await writeScheduleArm('a', ARM)).toEqual({ ok: false, reason: 'failed' })
    })

    test('a clear after an arm write reads that write fresh and empties it', async () => {
        expect(await writeScheduleArm('a', ARM)).toEqual({ ok: true })
        expect((await clearScheduleArmsForRestore()).ok).toBe(true)
        expect(parsed()).toEqual({ v: 1, arms: {} })
        expect(store.writes).toEqual([SCHEDULE_STATE_KEY, SCHEDULE_STATE_KEY])
    })
})

describe('readScheduleArms', () => {
    test('reports absent, loaded and unreadable; a malformed arm reads unarmed and an unavailable store reads unreadable', async () => {
        expect((await readScheduleArms()).mode).toBe('absent')
        put('{"v":1,"arms":{"a":{"hv":1,"hash":"h","at":1},"b":{"hv":2,"hash":"h","at":1},"c":{"hv":1,"hash":"h","at":"x"}}}')
        const read = await readScheduleArms()
        expect(read.mode).toBe('loaded')
        expect([...read.arms.keys()]).toEqual(['a'])
        put('{"v":2}')
        expect(await readScheduleArms()).toMatchObject({ mode: 'unreadable' })
        rig.selection = 'unavailable'
        expect((await readScheduleArms()).mode).toBe('unreadable')
        rig.selection = 'store'
        store.failRead = () => new Error('disk')
        expect((await readScheduleArms()).mode).toBe('unreadable')
    })
})

describe('T3b-9 the arm auth', () => {
    test.each<[string, unknown, { tools: boolean, files: boolean }]>([
        ['tools only', { tools: true }, { tools: true, files: false }],
        ['tools and files', { tools: true, files: true }, { tools: true, files: true }],
        ['tools and files false', { tools: true, files: false }, { tools: true, files: false }],
        ['files alone', { files: true }, { tools: false, files: false }],
        ['tools the string yes', { tools: 'yes' }, { tools: false, files: false }],
        ['tools false', { tools: false, files: true }, { tools: false, files: false }],
        ['files a string', { tools: true, files: 'x' }, { tools: false, files: false }],
        ['a null auth', null, { tools: false, files: false }],
        ['an array auth', [], { tools: false, files: false }],
        ['a string auth', 'tools', { tools: false, files: false }],
    ])('%s reads %j', (_name, auth, expected) => {
        expect(armAuthOf({ hv: 1, hash: 'h', at: 1, auth })).toEqual(expected)
    })

    test('an arm that is not an object, or has no auth, reads off', () => {
        for (const arm of [null, undefined, 'x', 4, [], { hv: 1 }]) {
            expect(armAuthOf(arm)).toEqual({ tools: false, files: false })
        }
    })

    test('the Tauri read returns auth only for a well-formed one and the write keeps it', async () => {
        put(JSON.stringify({ v: 1, arms: {
            a: { ...ARM, auth: { tools: true, files: true } }, b: { ...ARM, auth: { files: true } }, c: { ...ARM, auth: { tools: true, files: 'x' } }, d: ARM,
        } }))
        const read = await readScheduleArms()
        expect(read.arms.get('a')).toEqual({ ...ARM, auth: { tools: true, files: true } })
        expect(read.arms.get('b')).toEqual(ARM)
        expect(read.arms.get('c')).toEqual(ARM)
        expect(read.arms.get('d')).toEqual(ARM)
        expect(await writeScheduleArm('e', makeArm('h2', 9, { tools: true, files: false }))).toEqual({ ok: true })
        expect(parsed().arms).toMatchObject({ e: { hv: 1, hash: 'h2', at: 9, auth: { tools: true, files: false } } })
        expect((await readScheduleArms()).arms.get('e')).toEqual({ hv: 1, hash: 'h2', at: 9, auth: { tools: true, files: false } })
    })

    test.each<[string, unknown, boolean]>([
        ['exactly true with tools on', { tools: true, appData: true }, true],
        ['the string true', { tools: true, appData: 'true' }, false],
        ['the number 1', { tools: true, appData: 1 }, false],
        ['false', { tools: true, appData: false }, false],
        ['tools off', { tools: false, appData: true }, false],
    ])('appData is carried for %s: %j', (_name, auth, carried) => {
        expect(armAuthOf({ hv: 1, hash: 'h', at: 1, auth }).appData).toBe(carried ? true : undefined)
    })

    test.each<[string, unknown, boolean]>([
        ['exactly true with tools and files on', { tools: true, files: true, deletes: true }, true],
        ['the string true', { tools: true, files: true, deletes: 'true' }, false],
        ['files off', { tools: true, files: false, deletes: true }, false],
        ['files absent', { tools: true, deletes: true }, false],
        ['tools off', { tools: false, files: true, deletes: true }, false],
    ])('deletes is carried for %s: %j', (_name, auth, carried) => {
        expect(armAuthOf({ hv: 1, hash: 'h', at: 1, auth }).deletes).toBe(carried ? true : undefined)
    })

    test('a write with deletes passes the record guard, keeps it, and a restore clear drops it', async () => {
        put(JSON.stringify({ v: 1 }))
        expect(await writeScheduleArm('e', makeArm('h2', 9, { tools: true, files: true, deletes: true }))).toEqual({ ok: true })
        expect((await readScheduleArms()).arms.get('e')?.auth).toEqual({ tools: true, files: true, deletes: true })
        expect((await clearScheduleArmsForRestore()).ok).toBe(true)
        expect(JSON.stringify(parsed())).not.toContain('deletes')
    })

    test('a write with appData passes the record guard, keeps it, and a restore clear drops it', async () => {
        put(JSON.stringify({ v: 1 }))
        expect(await writeScheduleArm('e', makeArm('h2', 9, { tools: true, files: false, appData: true }))).toEqual({ ok: true })
        expect((await readScheduleArms()).arms.get('e')?.auth).toEqual({ tools: true, files: false, appData: true })
        expect((await clearScheduleArmsForRestore()).ok).toBe(true)
        expect(JSON.stringify(parsed())).not.toContain('appData')
    })

    test('a restore clear removes the auth with the arms', async () => {
        put(JSON.stringify({ v: 1, arms: { a: { ...ARM, auth: { tools: true, files: true } } } }))
        expect((await clearScheduleArmsForRestore()).ok).toBe(true)
        expect(parsed().arms).toEqual({})
        expect(JSON.stringify(parsed())).not.toContain('auth')
    })
})

describe('T2-1b the Tauri path stays unconditional', () => {
    test('every state-key write of the four writers, on a Tauri page, is an unconditional write and no request leaves the page', async () => {
        const conditions: unknown[] = []
        const write = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            conditions.push(condition)
            return await write(key, bytes, condition)
        }
        const fetched = vi.fn()
        vi.stubGlobal('fetch', fetched)
        try {
            expect(await writeScheduleArm('a', ARM)).toEqual({ ok: true })
            expect(await patchScheduleState(() => ({ patch: { set: { remind: { k: 1 } } }, result: 'p' }))).toEqual({ ok: true, result: 'p' })
            expect(await updateScheduleState(
                (view) => ({ next: { ...view, ledger: { x: 1 } }, result: 'u' }),
                { sealed: 'sealed', unsupported: 'unsupported', unreadable: 'unreadable', failed: 'failed' },
            )).toBe('u')
            expect((await clearScheduleArmsForRestore()).ok).toBe(true)
        } finally {
            vi.unstubAllGlobals()
        }
        expect(conditions).toEqual(['unconditional', 'unconditional', 'unconditional', 'unconditional'])
        expect(fetched).not.toHaveBeenCalled()
        expect(parsed()).toEqual({ v: 1, arms: {}, remind: { k: 1 }, ledger: { x: 1 } })
    })
})
