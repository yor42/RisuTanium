// @vitest-environment node
/**
 * Side stores that fall back after a pull: the browser loses a restored value in a power cut or a forced end, and it must
 * not be published without a question. The real modules run over the recording fake, whose side stores model what
 * reaches the disk (`sideFakes().cut`). Nothing here imports the durability modules, so a test fails on the behavior.
 * Synthetic data only.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { GOOGLE_SEARCH_STORE, HYPA_VECTOR_STORE, IRIS_STORE, MCP_TOOL_CALLS_STORE, PLUGIN_SAFE_STORE, UI_PREFS_KEYS, type ForageStoreConfig } from '../../rtb/sideStoreConfig'
import { readSideStores } from '../../rtb/sideStores'
import { sideValueOf } from '../heldSides'
import { clearLandedPageForTests } from '../pullCommit'
import type { SyncAnswer, SyncAsk } from '../syncAsk'
import { SyncNativeError } from '../syncNative'
import { SYNCED_SIDE_IDS } from '../syncSides'
import {
    askOfResult, cutSync, didOf, editPreset, forgeRoot, killedSync, mineAnswer, rootOf, runWorld, stopOfResult, syncedWorld,
    type RunWorld, type SideFakes,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const LS = 'side.plugin-safe-ls'
const IRIS = 'side.iris'
const MCP = 'side.mcp-tool-calls'
/** The device-local names, as they are on disk. */
const MARKS: ForageStoreConfig = { name: 'risutanium-sync-marks', storeName: 'marks' }
const RECEIPT_KEY = 'risutanium.sync.receipt'
const A_KEY = 'safe_plugin_a'
const B_KEY = 'safe_plugin_b'

const FORAGE_SIDES: readonly (readonly [string, ForageStoreConfig])[] = [
    [IRIS, IRIS_STORE],
    ['side.google-search', GOOGLE_SEARCH_STORE],
    ['side.hypa-vector', HYPA_VECTOR_STORE],
    ['side.plugin-safe', PLUGIN_SAFE_STORE],
    [MCP, MCP_TOOL_CALLS_STORE],
]

type Version = 'old' | 'new'
type Fill = (sides: SideFakes, version: Version) => void

const lsFill: Fill = (sides, version) => {
    sides.storage.setItem(A_KEY, `${version} a`)
    sides.storage.setItem(B_KEY, `${version} b`)
}

const forageFill = (config: ForageStoreConfig): Fill => (sides, version) => {
    const store = sides.forage(config)
    void store.clear()
    void store.setItem('a', { v: `${version} a` })
    void store.setItem('b', { v: `${version} b` })
}

const both = (...fills: Fill[]): Fill => (sides, version) => fills.forEach(fill => fill(sides, version))

/** This PC in sync with the old values on disk, and a new sync of B's waiting in the folder. */
async function waiting(fill: Fill): Promise<RunWorld> {
    const world = await syncedWorld({ targetInlay: null, targetSides: sides => fill(sides, 'old') })
    world.a.sides.settle()
    await world.pushOnB(async b => {
        fill(b.sides, 'new')
        await editPreset(b.backend, 'one')
    })
    return world
}

/** That sync pulled here; what the page wrote is not yet on disk unless it was flushed. */
async function pulled(fill: Fill): Promise<RunWorld> {
    const world = await waiting(fill)
    expect(didOf(await world.sync()).action).toBe('pulled')
    clearLandedPageForTests()
    return world
}

const valueOf = (world: RunWorld, id: string): Promise<string> => sideValueOf(world.a.kId, id, world.a.sides.backends)
const baseOf = (world: RunWorld): string => world.native.record?.base?.snapId as string
const rootSide = (world: RunWorld, id: string, snapId = baseOf(world)): string => rootOf(world.b, snapId).side[id]
const entriesOf = (world: RunWorld) => world.native.record?.heldSides ?? {}
const expectedOf = (world: RunWorld): unknown => world.a.sides.forage(MARKS).data.get(LS)
const receiptOf = (world: RunWorld): string | null => world.a.sides.storage.getItem(RECEIPT_KEY)
const storageOf = (world: RunWorld): [string, string][] => [...world.a.sides.storage.data].filter(([key]) => key.startsWith('safe_plugin_'))
const forageOf = (world: RunWorld, config: ForageStoreConfig) => [...world.a.sides.forage(config).data].sort(([x], [y]) => (x < y ? -1 : 1))
const rootCount = (world: RunWorld): number => world.native.roots.size
const storesAnswer = (ask: SyncAsk, decision: 'mine' | 'synced', id = LS): SyncAnswer => ({ act: 'stores', stores: { [id]: decision }, fingerprint: ask.fingerprint })

/** The store question about one store, with nothing uploaded and nothing expected any more. */
async function asksAbout(world: RunWorld, id = LS): Promise<SyncAsk> {
    const roots = rootCount(world)
    const ask = askOfResult(await world.sync())
    expect(ask.case).toBe('held-store')
    expect(ask.stores.map(store => ({ id: store.id, synced: store.synced }))).toEqual([{ id, synced: true }])
    expect(rootCount(world)).toBe(roots)
    expect(expectedOf(world)).toBeUndefined()
    return ask
}

function failFlush(world: RunWorld, config: ForageStoreConfig, once = false): void {
    const flush = world.a.sides.backends.flushForage
    let failing = true
    world.a.sides.backends.flushForage = async found => {
        if (failing && found.name === config.name) {
            failing = !once
            throw new Error('the database cannot be flushed')
        }
        await flush?.(found)
    }
}

// ---------------------------------------------------------------- the localStorage store

describe('a lost restore of the plugin localStorage store (reproducers)', () => {
    test('T1: the whole batch is lost: asked, nothing uploaded', async () => {
        const world = await pulled(lsFill)
        world.a.sides.cut()
        await asksAbout(world)
    })

    test('T2: a plugin wrote another key after the start: still asked', async () => {
        const world = await pulled(lsFill)
        world.a.sides.cut()
        world.a.sides.storage.setItem('safe_plugin_run', 'ran')
        await asksAbout(world)
    })

    // The restore is: remove a, remove b, write a, write b, then the receipt.
    test.each([0, 1, 2, 3])('T3: the batch is cut after %i writes: the half store is asked about', async writes => {
        const world = await pulled(lsFill)
        world.a.sides.cut({ storage: writes })
        await asksAbout(world)
    })

    test('T3 (guard): every value on disk and no receipt: nothing to do, and nothing stays expected', async () => {
        const world = await pulled(lsFill)
        world.a.sides.cut({ storage: 4 })
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(expectedOf(world)).toBeUndefined()
    })

    test('T6: after an upload of a plugin write the store falls back: asked, with the uploaded value as the synced copy', async () => {
        const world = await pulled(lsFill)
        const pulledValue = rootSide(world, LS)
        world.a.sides.storage.setItem('safe_plugin_run', 'ran')
        expect(didOf(await world.sync()).action).toBe('pushed')
        const own = rootSide(world, LS)
        expect(own).not.toBe(pulledValue)
        world.a.sides.cut()
        await asksAbout(world)
        expect(entriesOf(world)[LS]).toEqual({ target: own, at: null })
    })
})

describe('the entry is written before the expected receipt goes', () => {
    test('E1: a run killed at the write keeps the expected receipt and the next Sync asks', async () => {
        const world = await pulled(lsFill)
        world.a.sides.cut()
        const roots = rootCount(world)
        await killedSync(world, 'before:heldSide')
        expect(expectedOf(world)).toBeDefined()
        expect(rootCount(world)).toBe(roots)
        await asksAbout(world)
    })

    test('E1: a write that fails once keeps the expected receipt and the next Sync asks', async () => {
        const world = await pulled(lsFill)
        world.a.sides.cut()
        const roots = rootCount(world)
        vi.spyOn(world.native, 'heldSide').mockRejectedValueOnce(new SyncNativeError('io'))
        expect((await world.sync()).kind).toBe('stopped')
        expect(expectedOf(world)).toBeDefined()
        expect(rootCount(world)).toBe(roots)
        await asksAbout(world)
    })
})

// ---------------------------------------------------------------- IndexedDB stores

describe('an IndexedDB store a pull replaced survives a cut (reproducers)', () => {
    test.each(FORAGE_SIDES)('T4: %s', async (id, config) => {
        const world = await pulled(forageFill(config))
        const roots = rootCount(world)
        world.a.sides.cut()
        expect(forageOf(world, config)).toEqual([['a', { v: 'new a' }], ['b', { v: 'new b' }]])
        expect(await valueOf(world, id)).toBe(rootSide(world, id))
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(rootCount(world)).toBe(roots)
    })

    // The restore is: clear, write a, write b.
    test.each([1, 2])('T5: a cut after %i of the restore writes leaves it whole', async writes => {
        const world = await pulled(forageFill(IRIS_STORE))
        const roots = rootCount(world)
        world.a.sides.cut({ forage: writes })
        expect(forageOf(world, IRIS_STORE)).toEqual([['a', { v: 'new a' }], ['b', { v: 'new b' }]])
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(rootCount(world)).toBe(roots)
    })

    test('T7: "Keep mine" over a pull that failed at a second store: the first stays whole after a cut', async () => {
        const world = await waiting(both(forageFill(IRIS_STORE), forageFill(MCP_TOOL_CALLS_STORE)))
        const mcp = world.a.sides.forage(MCP_TOOL_CALLS_STORE)
        mcp.setItem = async () => { throw new Error('the store cannot write') }
        expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
        clearLandedPageForTests()
        expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
        clearLandedPageForTests()
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('worn')
        expect(didOf(await world.sync(mineAnswer(ask))).action).toBe('pushed')
        clearLandedPageForTests()
        const roots = rootCount(world)
        world.a.sides.cut({ only: IRIS_STORE })
        expect(forageOf(world, IRIS_STORE)).toEqual([['a', { v: 'new a' }], ['b', { v: 'new b' }]])
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(rootCount(world)).toBe(roots)
    })

    test('T8: a half-written store written back after "Keep mine" stays whole after a cut', async () => {
        const world = await waiting(forageFill(IRIS_STORE))
        const iris = world.a.sides.forage(IRIS_STORE)
        const write = iris.setItem.bind(iris)
        let failing = true
        iris.setItem = async (key, value) => {
            if (failing && key === 'b') {
                throw new Error('the store cannot write')
            }
            await write(key, value)
        }
        expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
        clearLandedPageForTests()
        expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
        clearLandedPageForTests()
        expect(didOf(await world.sync(mineAnswer(askOfResult(await world.sync())))).action).toBe('pushed')
        clearLandedPageForTests()
        world.a.sides.settle()
        failing = false
        expect(didOf(await world.sync()).held).toEqual([{ id: IRIS, state: 'restored' }])
        clearLandedPageForTests()
        const roots = rootCount(world)
        world.a.sides.cut()
        expect(forageOf(world, IRIS_STORE)).toEqual([['a', { v: 'new a' }], ['b', { v: 'new b' }]])
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(rootCount(world)).toBe(roots)
    })
})

// ---------------------------------------------------------------- the answers

const OLD = [[A_KEY, 'old a'], [B_KEY, 'old b']]
const NEW = [[A_KEY, 'new a'], [B_KEY, 'new b']]
const sortedStorage = (world: RunWorld) => storageOf(world).sort(([x], [y]) => (x < y ? -1 : 1))

describe('T9: every answer ends the question', () => {
    async function asked(): Promise<{ world: RunWorld, ask: SyncAsk }> {
        const world = await pulled(lsFill)
        world.a.sides.cut()
        return { world, ask: await asksAbout(world) }
    }

    async function pluginWriteThenSync(world: RunWorld): Promise<void> {
        clearLandedPageForTests()
        world.a.sides.storage.setItem('safe_plugin_run', 'ran')
        expect(didOf(await world.sync()).action).toBe('pushed')
    }

    test('"the synced copy" writes it back and the next Sync uploads without a question', async () => {
        const { world, ask } = await asked()
        expect(didOf(await world.sync(storesAnswer(ask, 'synced'))).held).toEqual([{ id: LS, state: 'restored' }])
        expect(sortedStorage(world)).toEqual(NEW)
        await pluginWriteThenSync(world)
    })

    test('"this PC\'s copy" uploads the old one and the next Sync uploads without a question', async () => {
        const { world, ask } = await asked()
        expect(didOf(await world.sync(storesAnswer(ask, 'mine'))).action).toBe('pushed')
        expect(sortedStorage(world)).toEqual(OLD)
        expect(rootSide(world, LS)).toBe(await valueOf(world, LS))
        await pluginWriteThenSync(world)
    })

    test('not answering changes nothing and the next Sync asks again', async () => {
        const { world, ask } = await asked()
        const roots = rootCount(world)
        const again = askOfResult(await world.sync())
        expect(again.fingerprint).toEqual(ask.fingerprint)
        expect(rootCount(world)).toBe(roots)
        expect(sortedStorage(world)).toEqual(OLD)
    })

    test('an expected receipt that cannot be removed does not ask again within the answering run', async () => {
        const world = await pulled(lsFill)
        world.a.sides.cut()
        world.a.sides.forage(MARKS).removeItem = async () => { throw new Error('the database cannot be written') }
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('held-store')
        expect(didOf(await world.sync(storesAnswer(ask, 'mine'))).action).toBe('pushed')
    })
})

describe('after an answer or a finding', () => {
    test('T10: written back and cut again: asked again', async () => {
        const world = await pulled(lsFill)
        world.a.sides.cut()
        const ask = await asksAbout(world)
        // With the removal of the first expected receipt on disk, only the receipt the write-back arms can bring the question back.
        world.a.sides.settle()
        expect(didOf(await world.sync(storesAnswer(ask, 'synced'))).held).toEqual([{ id: LS, state: 'restored' }])
        clearLandedPageForTests()
        world.a.sides.cut()
        await asksAbout(world)
    })

    test('T11: an uploaded answer whose removal was lost: removed again, no question and no entry', async () => {
        const world = await pulled(lsFill)
        world.a.sides.cut()
        const ask = await asksAbout(world)
        expect(didOf(await world.sync(storesAnswer(ask, 'mine'))).action).toBe('pushed')
        await world.a.sides.forage(MARKS).setItem(LS, 'a lost removal')
        const heldSide = vi.spyOn(world.native, 'heldSide')
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(heldSide).not.toHaveBeenCalled()
        expect(expectedOf(world)).toBeUndefined()
    })

    test.each(['a plugin write', 'the old value set back', 'the store emptied'] as const)('T12 (guard): %s is no lost restore', async change => {
        const world = await pulled(lsFill)
        const storage = world.a.sides.storage
        if (change === 'a plugin write') {
            storage.setItem('safe_plugin_run', 'ran')
        } else if (change === 'the old value set back') {
            storage.setItem(A_KEY, 'old a')
            storage.setItem(B_KEY, 'old b')
        } else {
            storage.removeItem(A_KEY)
            storage.removeItem(B_KEY)
        }
        expect(didOf(await world.sync()).action).toBe('pushed')
    })
})

// ---------------------------------------------------------------- the pull's own order

describe('the durability step of a pull', () => {
    test.each([
        ['an IndexedDB store', IRIS, forageFill(IRIS_STORE), IRIS_STORE],
        ['the receipt database', LS, lsFill, MARKS],
    ] as const)('T13: a flush of %s that fails once stops before the base moves', async (_name, id, fill, config) => {
        const world = await waiting(fill)
        failFlush(world, config, true)
        const from = world.ops.length
        const stop = stopOfResult(await world.sync())
        expect(stop.code).toBe('replace-failed')
        expect(stop.items).toEqual([{ kind: 'side', ref: id, state: 'failed', cause: 'flush' }])
        expect(world.ops.slice(from)).not.toContain('native:pullAdvance')
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('pulled')
    })

    test('a page that cannot flush a browser database stops before the base moves', async () => {
        const world = await waiting(forageFill(IRIS_STORE))
        delete world.a.sides.backends.flushForage
        const from = world.ops.length
        const stop = stopOfResult(await world.sync())
        expect(stop.code).toBe('replace-failed')
        expect(stop.items).toEqual([{ kind: 'side', ref: IRIS, state: 'failed', cause: 'flush' }])
        expect(world.ops.slice(from)).not.toContain('native:pullAdvance')
    })

    test('T14: when the base advances the stores are on disk and the receipt is the last write', async () => {
        const world = await waiting(both(lsFill, forageFill(IRIS_STORE)))
        const advance = world.native.pullAdvance.bind(world.native)
        const seen: { iris: number, expected: unknown, onDisk: unknown, receipt: string | null, last: string | null }[] = []
        vi.spyOn(world.native, 'pullAdvance').mockImplementation(async (token, table) => {
            seen.push({
                iris: world.a.sides.forage(IRIS_STORE).pending,
                expected: expectedOf(world),
                onDisk: world.a.sides.forage(MARKS).onDisk.get(LS),
                receipt: receiptOf(world),
                last: world.a.sides.storage.lastKey,
            })
            await advance(token, table)
        })
        expect(didOf(await world.sync()).action).toBe('pulled')
        expect(seen).toHaveLength(1)
        expect(seen[0].iris).toBe(0)
        expect(seen[0].receipt).toEqual(expect.any(String))
        expect(seen[0].expected).toBe(seen[0].receipt)
        expect(seen[0].onDisk).toBe(seen[0].receipt)
        expect(seen[0].last).toBe(RECEIPT_KEY)
    })

    test('T15: killed before the base advances, with the localStorage writes lost: recovered with a new receipt', async () => {
        const world = await waiting(lsFill)
        await cutSync(world, 'before:pullAdvance')
        const first = expectedOf(world)
        world.a.sides.cut()
        expect(didOf(await world.sync()).action).toBe('pulled')
        expect(sortedStorage(world)).toEqual(NEW)
        expect(expectedOf(world)).not.toBe(first)
        expect(receiptOf(world)).toBe(expectedOf(world))
    })

    test('T15: recovery arms a receipt for a store it did not write again', async () => {
        const world = await waiting(both(lsFill, forageFill(MCP_TOOL_CALLS_STORE)))
        const mcp = world.a.sides.forage(MCP_TOOL_CALLS_STORE)
        const write = mcp.setItem.bind(mcp)
        let written = false
        mcp.setItem = async (key, value) => {
            await write(key, value)
            written = key === 'b'
        }
        const read = world.native.baseRead.bind(world.native)
        const spy = vi.spyOn(world.native, 'baseRead').mockImplementation(async token => {
            if (written) {
                written = false
                throw new Error('before W2')
            }
            return await read(token)
        })
        // The pull turns the throw into a stop; nothing of the durability step or the base advance ran.
        expect(stopOfResult(await world.sync()).code).toBe('internal')
        expect(expectedOf(world)).toBeDefined()
        spy.mockRestore()
        mcp.setItem = write
        world.native.restart()
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('pulled')
        clearLandedPageForTests()
        world.a.sides.cut()
        await asksAbout(world)
    })
})

// ---------------------------------------------------------------- a record and data of other builds, and what is not judged

describe('T18 and T19: what the check leaves alone', () => {
    test('T18a (guard): an entry without a receipt is asked about as today', async () => {
        const world = await pulled(lsFill)
        const target = rootSide(world, LS)
        world.a.sides.storage.setItem(A_KEY, 'old a')
        world.a.sides.storage.removeItem(RECEIPT_KEY)
        await world.a.sides.forage(MARKS).removeItem(LS)
        const record = world.native.record as NonNullable<typeof world.native.record>
        record.heldSides = { [LS]: { target, at: null } }
        expect(askOfResult(await world.sync()).case).toBe('held-store')
    })

    test('T18a: an entry that is there is never replaced', async () => {
        const world = await syncedWorld({ targetInlay: null, targetSides: sides => lsFill(sides, 'old') })
        const earlier = rootSide(world, LS)
        await world.pushOnB(async b => {
            lsFill(b.sides, 'new')
            await editPreset(b.backend, 'one')
        })
        expect(didOf(await world.sync()).action).toBe('pulled')
        clearLandedPageForTests()
        // Neither the entry's `at` nor its `target` is what the store holds, so the entry is `changed`.
        world.a.sides.storage.setItem(A_KEY, 'something else')
        world.a.sides.storage.removeItem(RECEIPT_KEY)
        const entry = { target: earlier, at: 'f'.repeat(64) }
        const record = world.native.record as NonNullable<typeof world.native.record>
        record.heldSides = { [LS]: entry }
        const heldSide = vi.spyOn(world.native, 'heldSide')
        expect(askOfResult(await world.sync()).case).toBe('held-store')
        expect(entriesOf(world)[LS]).toEqual(entry)
        expect(heldSide).not.toHaveBeenCalled()
        expect(expectedOf(world)).toBeUndefined()
    })

    test('T18b (guard): a lost receipt beside the value of the base\'s root asks nothing', async () => {
        const world = await pulled(lsFill)
        world.a.sides.storage.removeItem(RECEIPT_KEY)
        const heldSide = vi.spyOn(world.native, 'heldSide')
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(heldSide).not.toHaveBeenCalled()
        expect(expectedOf(world)).toBeUndefined()
    })

    test('T19: without a base nothing is judged', async () => {
        const world = await runWorld({ targetInlay: null, targetSides: sides => lsFill(sides, 'new') })
        await world.a.sides.forage(MARKS).setItem(LS, 'expected')
        const heldSide = vi.spyOn(world.native, 'heldSide')
        expect(askOfResult(await world.sync()).case).toBe('join')
        expect(heldSide).not.toHaveBeenCalled()
        expect(expectedOf(world)).toBe('expected')
    })

    test('T19: with a damaged base root nothing is judged', async () => {
        const world = await pulled(lsFill)
        const base = baseOf(world)
        forgeRoot(world, rootOf(world.b, base), 'u'.repeat(25) + 's', { lineage: [base] })
        world.native.plantRoot(base, new Uint8Array([1, 2, 3]))
        world.a.sides.cut()
        await world.a.sides.forage(MARKS).setItem(LS, 'expected')
        const heldSide = vi.spyOn(world.native, 'heldSide')
        await world.sync()
        expect(heldSide).not.toHaveBeenCalled()
        expect(expectedOf(world)).toBe('expected')
    })

    test('T19: a store that cannot be read is not judged', async () => {
        const world = await pulled(lsFill)
        world.a.sides.cut()
        const read = world.a.sides.storage.getItem.bind(world.a.sides.storage)
        world.a.sides.storage.getItem = key => {
            if (key.startsWith('safe_plugin_')) {
                throw new Error('the store cannot be read')
            }
            return read(key)
        }
        await world.a.sides.forage(MARKS).setItem(LS, 'expected')
        const heldSide = vi.spyOn(world.native, 'heldSide')
        await world.sync()
        expect(heldSide).not.toHaveBeenCalled()
        expect(expectedOf(world)).toBe('expected')
    })

    test('T21 (guard): the receipt and its database travel in no section, synced side or preference list', async () => {
        const world = await pulled(lsFill)
        const sections = await readSideStores(world.a.sides.backends)
        const keys: string[] = []
        for (const input of Object.values(sections)) {
            if ('unreadable' in input) {
                continue
            }
            for await (const record of input.records) {
                keys.push(record.key)
            }
        }
        expect(keys).not.toContain(RECEIPT_KEY)
        expect(keys).not.toContain(LS)
        expect(UI_PREFS_KEYS).not.toContain(RECEIPT_KEY)
        expect(RECEIPT_KEY.startsWith('safe_plugin_')).toBe(false)
        expect(SYNCED_SIDE_IDS.map(String)).not.toContain(MARKS.name)
    })
})

// ---------------------------------------------------------------- a store that can never be settled

describe('a browser store that can never be settled does not stop "Keep mine"', () => {
    async function worn(world: RunWorld): Promise<SyncAsk> {
        expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
        clearLandedPageForTests()
        expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
        clearLandedPageForTests()
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('worn')
        return ask
    }

    async function ends(world: RunWorld, ask: SyncAsk, write: () => void): Promise<void> {
        expect(didOf(await world.sync(mineAnswer(ask))).action).toBe('pushed')
        clearLandedPageForTests()
        write()
        expect(didOf(await world.sync()).action).toBe('pushed')
    }

    test('T23: an IndexedDB store whose flush always fails', async () => {
        const world = await waiting(forageFill(IRIS_STORE))
        failFlush(world, IRIS_STORE)
        const ask = await worn(world)
        await ends(world, ask, () => { void world.a.sides.forage(IRIS_STORE).setItem('c', { v: 'plugin' }) })
    })

    test('T23: a receipt database whose flush always fails', async () => {
        const world = await waiting(lsFill)
        failFlush(world, MARKS)
        const ask = await worn(world)
        await ends(world, ask, () => world.a.sides.storage.setItem('safe_plugin_run', 'ran'))
    })

    test('T24: a receipt that cannot be written to localStorage', async () => {
        const world = await waiting(lsFill)
        const storage = world.a.sides.storage
        const write = storage.setItem.bind(storage)
        storage.setItem = (key, value) => {
            if (key === RECEIPT_KEY) {
                throw new Error('localStorage is full')
            }
            write(key, value)
        }
        expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
        expect(expectedOf(world)).toBeUndefined()
        clearLandedPageForTests()
        expect(stopOfResult(await world.sync()).code).toBe('replace-failed')
        clearLandedPageForTests()
        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('worn')
        await ends(world, ask, () => world.a.sides.storage.setItem('safe_plugin_run', 'ran'))
    })
})
