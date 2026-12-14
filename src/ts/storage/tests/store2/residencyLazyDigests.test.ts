import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import { DBState } from 'src/ts/stores.svelte'
import type { Database, character } from 'src/ts/storage/database.svelte'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { resetStore2BootForTest } from 'src/ts/storage/store2/bootActive'
import { previousEntryOf, previousFrom, type PreviousEncoding } from 'src/ts/storage/store2/codec'
import { createKeyMint } from 'src/ts/storage/store2/commit'
import type { ShardEntry } from 'src/ts/storage/store2/format'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import { registerEntityUnits } from 'src/ts/storage/store2/previousOfTree'
import { createResidency, type Residency } from 'src/ts/storage/store2/residency'
import { getResidency, registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { createSaveEncoder, type SaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { getActiveStore2Save, resetStore2SaveForTest } from 'src/ts/storage/store2/saveActive'
import { restoreColdCharacter } from 'src/ts/process/coldCharacterRestore'
import { resetRetainedForTest } from 'src/ts/process/coldRetained'
import { bootThroughDispatch, countedBackend, createClock, seedTree, testEnv } from '../store2SaveKit'
import { buildSmall, chat, encodeWith, message, mulberry32, profileWithChats, prosePool, seededEnv, type Obj } from './codecFixtures'

/**
 * Lazy digest hydration: a restored character's units take their digests after the install, by a drain or by the first
 * reader that needs them. The first section runs the real restore over the real residency: no digest at install, the
 * drain and the byte cap. The second runs the encoder with a flush port over an encoding whose character has no digests,
 * as the boot leaves an archived character's units: every reader that compares, reuses or carries units must flush
 * first. A control row in each shows the reader answers over a missing digest when nothing flushes, so the flush is the
 * only thing that makes the answer right.
 */

type Plain = Record<string, unknown>

async function noPause(): Promise<void> {}

// ---- the restore, through the real dispatch ----

interface Page {
    database: Database
    encoder: SaveEncoder
    residency: Residency
    /** The drain steps the residency scheduled and has not run. */
    drains: Array<() => void>
    chaIds: string[]
}

async function pageOf(options: { pendingDigestBytes?: number, dispatch?: boolean, stepMs?: number } = {}): Promise<Page> {
    const counted = countedBackend()
    const source = { ...(buildSmall(3) as unknown as Obj), archiveCharacters: true } as unknown as Database
    ;(source as unknown as Obj).characterOrder = (source.characters as unknown as Plain[]).map(slot => slot.chaId)
    await seedTree(counted.memory, JSON.parse(JSON.stringify(source)) as Database, testEnv(createClock(), 4242), createListDerivation())
    const boot = await bootThroughDispatch(counted.backend, { lists: createListDerivation() })
    if (boot.result.kind !== 'store2') {
        throw new Error(`The boot answered ${boot.result.kind}.`)
    }
    const database = boot.result.database
    ;(DBState as { db: unknown }).db = database
    const context = getActiveStore2Save()
    if (context === null || context.encoder === undefined) {
        throw new Error('No save context.')
    }
    const drains: Array<() => void> = []
    if (options.dispatch === true) {
        // The page's own encoder and residency, as the dispatch bound them to each other.
        const dispatched = getResidency()
        if (dispatched === null) {
            throw new Error('The page registered no residency.')
        }
        return { database, encoder: context.encoder, residency: dispatched, drains, chaIds: (database.characters as unknown as Plain[]).map(slot => String(slot.chaId)) }
    }
    let own: Residency | null = null
    const encoder = createSaveEncoder({
        previous: context.encoder.acknowledged(), lists: context.lists, ...(context.env === undefined ? {} : { env: context.env }), chatKeyOf: one => one,
        flushDigests: u => own?.flush(u),
    })
    const residency = createResidency({
        backend: counted.backend, context: { lists: context.lists, env: context.env, encoder },
        scheduleDrain: step => { drains.push(step) },
        ...(options.pendingDigestBytes === undefined ? {} : { pendingDigestBytes: options.pendingDigestBytes }),
        // A clock that moves one tick per read, so a step of `stepMs` ticks visits a few units and yields.
        ...(options.stepMs === undefined ? {} : { clock: (() => { let tick = 0; return () => ++tick })(), drainStepMs: options.stepMs }),
    })
    own = residency
    registerResidency(residency)
    return { database, encoder, residency, drains, chaIds: (database.characters as unknown as Plain[]).map(slot => String(slot.chaId)) }
}

function slotOf(page: Page, chaId: string): Plain {
    const slot = (page.database.characters as unknown as Plain[]).find(candidate => candidate.chaId === chaId)
    if (slot === undefined) {
        throw new Error(`No slot ${chaId}.`)
    }
    return slot
}

function entryOf(encoding: PreviousEncoding, chaId: string): ShardEntry {
    const u = encoding.entities.get(`${chaId}#0`)
    const entry = u === undefined ? undefined : previousEntryOf(encoding, u)
    if (entry === undefined) {
        throw new Error(`No entry ${chaId}.`)
    }
    return entry
}

/** The identities of the units an entry names, with whether the encoding holds a digest for each. */
function digestsOf(encoding: PreviousEncoding, entry: ShardEntry): Map<string, boolean> {
    const found = new Map<string, boolean>()
    registerEntityUnits(entry, (identity) => { found.set(identity, encoding.units.get(identity)?.digest !== undefined) })
    return found
}

function allDigested(page: Page, chaId: string): boolean {
    const encoding = page.encoder.acknowledged()
    const states = [...digestsOf(encoding, entryOf(encoding, chaId)).values()]
    return states.length > 0 && states.every(held => held)
}

function noneDigested(page: Page, chaId: string): boolean {
    const encoding = page.encoder.acknowledged()
    const states = [...digestsOf(encoding, entryOf(encoding, chaId)).values()]
    return states.length > 0 && states.every(held => !held)
}

function runDrains(page: Page): number {
    let steps = 0
    while (page.drains.length > 0) {
        page.drains.shift()?.()
        steps++
    }
    return steps
}

async function restore(page: Page, chaId: string): Promise<void> {
    const outcome = await restoreColdCharacter(slotOf(page, chaId) as never, { byChaId: true, quiet: true })
    expect(outcome.status).toBe('restored')
}

beforeEach(() => {
    vi.clearAllMocks()
    resetStore2SaveForTest()
    resetResidencyForTest()
    resetStore2BootForTest()
    resetPageStorageModeForTests()
    resetRetainedForTest()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    resetStore2SaveForTest()
    resetResidencyForTest()
    resetStore2BootForTest()
    resetPageStorageModeForTests()
    resetRetainedForTest()
    vi.restoreAllMocks()
})

describe('T-H1, T-H5, T-H7: the queue and the drain', () => {
    test('T-H1 right after a restore no unit of the character has a digest, and after the drain all do', async () => {
        const page = await pageOf()
        const chaId = page.chaIds[0]
        expect(noneDigested(page, chaId)).toBe(true)

        await restore(page, chaId)

        expect(noneDigested(page, chaId)).toBe(true)
        expect(page.drains.length).toBe(1)
        expect(runDrains(page)).toBeGreaterThan(0)
        expect(allDigested(page, chaId)).toBe(true)
    })

    test('T-H1 a drain that runs out of its step budget schedules the next step and the steps together hydrate every unit', async () => {
        const page = await pageOf({ stepMs: 3 })
        const chaId = page.chaIds[0]
        await restore(page, chaId)

        page.drains.shift()?.()
        expect(allDigested(page, chaId)).toBe(false)
        expect(page.drains.length).toBe(1)

        expect(runDrains(page)).toBeGreaterThan(0)
        expect(allDigested(page, chaId)).toBe(true)
    })

    test('T-H5 a drain after an acknowledged pass that carried the character hydrates the units the new encoding holds', async () => {
        const page = await pageOf()
        const [first, second] = page.chaIds
        await restore(page, first)
        await restore(page, second)
        // A pass over the second character alone: the first is carried into the new acknowledged encoding.
        slotOf(page, second).description = 'edited after the restore'
        const plan = await page.encoder.plan(page.database, { marked: new Set([second]), modules: false, whole: false })
        const { mint } = createKeyMint(seededEnv(901), null)
        await plan.commitRequest().build({ mint, seq: 1, now: 1_700_000_000_000 })
        plan.acknowledge()
        expect(noneDigested(page, first)).toBe(true)

        runDrains(page)

        expect(allDigested(page, first)).toBe(true)
        expect(allDigested(page, second)).toBe(true)
    })

    test('T-H5 a drain after the acknowledged encoding was replaced by a copy of its units hydrates the copy the encoder holds now', async () => {
        const page = await pageOf()
        const chaId = page.chaIds[0]
        await restore(page, chaId)
        const before = page.encoder.acknowledged()
        // What a fast-forward adopts: the same encoding with every unit copied, so the queued entity's units are other objects.
        page.encoder.fastForward({ ...before, units: new Map([...before.units].map(([identity, unit]) => [identity, { ...unit }] as const)) })
        expect(page.encoder.acknowledged()).not.toBe(before)

        runDrains(page)

        expect(allDigested(page, chaId)).toBe(true)
    })

    test('T-H5 after a pass that encoded the character no step hydrates it again: the flush at the pass emptied the queue', async () => {
        const page = await pageOf()
        const chaId = page.chaIds[0]
        await restore(page, chaId)
        slotOf(page, chaId).description = 'edited after the restore'
        const plan = await page.encoder.plan(page.database, { marked: new Set([chaId]), modules: false, whole: false })
        const { mint } = createKeyMint(seededEnv(902), null)
        await plan.commitRequest().build({ mint, seq: 1, now: 1_700_000_000_000 })
        plan.acknowledge()
        const held = new Map([...page.encoder.acknowledged().units].map(([identity, unit]) => [identity, unit.digest]))

        runDrains(page)

        expect(allDigested(page, chaId)).toBe(true)
        for (const [identity, unit] of page.encoder.acknowledged().units) {
            expect(unit.digest, identity).toBe(held.get(identity))
        }
    })

    test('T-H7 an install that would pass the byte cap flushes the oldest queued character at once', async () => {
        const page = await pageOf({ pendingDigestBytes: 1 })
        const [first, second] = page.chaIds
        await restore(page, first)
        expect(noneDigested(page, first)).toBe(true)

        await restore(page, second)

        expect(allDigested(page, first)).toBe(true)
        expect(noneDigested(page, second)).toBe(true)
    })

    test('a flush of one entity leaves the others queued, and a flush of none hydrates every queued entity', async () => {
        const page = await pageOf()
        const [first, second] = page.chaIds
        await restore(page, first)
        await restore(page, second)
        page.residency.flush(entryOf(page.encoder.acknowledged(), first).u)
        expect(allDigested(page, first)).toBe(true)
        expect(noneDigested(page, second)).toBe(true)

        page.residency.flush()

        expect(allDigested(page, second)).toBe(true)
    })

    test('T-H3 the dispatch binds the encoder to the residency: a verdict of the page\'s own encoder straight after a restore is clean', async () => {
        const page = await pageOf({ dispatch: true })
        const chaId = page.chaIds[0]
        await restore(page, chaId)
        expect(noneDigested(page, chaId)).toBe(true)

        expect(page.encoder.verdictOf(slotOf(page, chaId) as unknown as character)).toBe('clean')
    })

    test('T-H3 the put-back verdict of a restored character straight after the restore is clean, not unknown', async () => {
        const page = await pageOf()
        const chaId = page.chaIds[0]
        await restore(page, chaId)
        expect(noneDigested(page, chaId)).toBe(true)

        expect(page.residency.verdict(slotOf(page, chaId) as unknown as character)).toBe('clean')
        expect(allDigested(page, chaId)).toBe(true)
    })
})

// ---- the encoder's readers over an undigested character ----

interface Lazy {
    db: Database
    slot: character
    chaId: string
    u: string
    previous: PreviousEncoding
    /** The digests the flush port gives back; `undigest()` takes them off again. */
    held: Map<string, string>
    flushes: Array<string | undefined>
    encoder: SaveEncoder
    undigest(): void
    entry: ShardEntry
}

function lazyOf(options: { flush: boolean, limits?: { sliceBytes?: number, shadowBudget?: number }, throws?: boolean }): Lazy {
    const rng = mulberry32(41)
    const pool = prosePool(rng, 20, 100, 300)
    const chats = Array.from({ length: 6 }, (_, c) => chat(rng, c, Array.from({ length: 4 }, (_, m) => message(rng, pool, m, 200))))
    const db = profileWithChats(chats)
    const slot = (db.characters as unknown as Obj[])[0] as unknown as character
    const lists = createListDerivation()
    const previous = previousFrom(encodeWith(db, { lists }))
    const chaId = String(slot.chaId)
    const u = previous.entities.get(`${chaId}#0`) as string
    const entry = previousEntryOf(previous, u) as ShardEntry
    const held = new Map<string, string>()
    const flushes: Array<string | undefined> = []
    const undigest = (): void => {
        registerEntityUnits(entry, (identity) => {
            const unit = previous.units.get(identity)
            if (unit !== undefined && unit.digest !== undefined) {
                held.set(identity, unit.digest)
                delete unit.digest
            }
        })
    }
    const encoder = createSaveEncoder({
        previous, lists, env: seededEnv(77), now: () => 1_700_000_000_000, chatKeyOf: one => one,
        verdictLimits: options.limits ?? { shadowBudget: 1024 },
        ...(options.flush
            ? {
                flushDigests: (which?: string) => {
                    flushes.push(which)
                    if (options.throws === true) {
                        throw new Error('the hash failed')
                    }
                    registerEntityUnits(entry, (identity) => {
                        const unit = previous.units.get(identity)
                        const digest = held.get(identity)
                        if (unit !== undefined && unit.digest === undefined && digest !== undefined && (which === undefined || which === u)) {
                            unit.digest = digest
                        }
                    })
                },
            }
            : {}),
    })
    undigest()
    return { db, slot, chaId, u, previous, held, flushes, encoder, undigest, entry }
}

describe('every reader flushes the character first', () => {
    test('control: with no flush port an undigested character is judged unknown, so the flush is what makes the answer', async () => {
        const rig = lazyOf({ flush: false })
        expect(rig.encoder.verdictOf(rig.slot)).toBe('unknown')
        expect(await rig.encoder.verdictOfYielding(rig.slot, noPause)).toBe('unknown')
        expect(rig.encoder.contentVerdictOf(rig.slot)).toBe('unknown')
    })

    test('T-H3 verdictOf, verdictOfYielding and contentVerdictOf straight after a restore are clean, each flushing the character', async () => {
        const rig = lazyOf({ flush: true })
        expect(rig.encoder.verdictOf(rig.slot)).toBe('clean')
        expect(rig.flushes).toEqual([rig.u])
        rig.undigest()
        expect(await rig.encoder.verdictOfYielding(rig.slot, noPause)).toBe('clean')
        rig.undigest()
        expect(rig.encoder.contentVerdictOf(rig.slot)).toBe('clean')
        expect(rig.flushes).toEqual([rig.u, rig.u, rig.u])
    })

    test('T-H3 the sliced verdict straight after a restore serves its slot, and a spare slot continues the sweep it opened', async () => {
        const rig = lazyOf({ flush: true, limits: { shadowBudget: 1024, sliceBytes: 1500 } })
        const slice = rig.encoder.sliceVerdictOf?.bind(rig.encoder)
        expect(slice).toBeDefined()
        if (slice === undefined) {
            return
        }
        // The whole verdict marks the character sliced, as the loop's first turn does.
        expect(await rig.encoder.verdictOfYielding(rig.slot, noPause)).toBe('clean')
        expect(rig.encoder.sliceStatus?.(rig.chaId, 0, 0)).toBe('slice')
        expect(await slice(rig.slot, noPause, { at: 100, windowMs: 0 })).toEqual({ verdict: 'clean', cleanSince: null, served: true })

        // The units lose their digests again (a reload), and the open sweep's next slot flushes before it judges.
        rig.undigest()
        rig.flushes.length = 0
        const next = await slice(rig.slot, noPause, { at: 200, windowMs: 0, continueOnly: true })

        expect(next.served).toBe(true)
        expect(next.verdict).toBe('clean')
        expect(rig.flushes.length).toBeGreaterThan(0)
    })

    test('T-H2 a marked pass over the restored character reuses every unit: nothing is rewritten for a character nobody edited', async () => {
        const rig = lazyOf({ flush: true })
        const plan = await rig.encoder.plan(rig.db, { marked: new Set([rig.chaId]), modules: false, whole: false })
        expect(plan.encoded).toContain(rig.chaId)
        expect(plan.unchanged).toBe(true)
        expect(rig.flushes).toEqual([rig.u])
    })

    test('T-H2 control: with no flush port the same pass rewrites the character', async () => {
        const rig = lazyOf({ flush: false })
        const plan = await rig.encoder.plan(rig.db, { marked: new Set([rig.chaId]), modules: false, whole: false })
        expect(plan.unchanged).toBe(false)
    })

    test('T-H2 an edit of one chat of the restored character writes that chat and not the others', async () => {
        const rig = lazyOf({ flush: true })
        const chats = (rig.slot as unknown as Obj).chats as Obj[]
        chats[2].note = 'edited after the restore'
        const eager = lazyOf({ flush: true })
        eager.encoder.verdictOf(eager.slot)
        ;((eager.slot as unknown as Obj).chats as Obj[])[2].note = 'edited after the restore'

        const lazy = await rig.encoder.plan(rig.db, { marked: new Set([rig.chaId]), modules: false, whole: false })
        const twin = await eager.encoder.plan(eager.db, { marked: new Set([eager.chaId]), modules: false, whole: false })

        expect(lazy.newUnits).toBe(twin.newUnits)
        expect(lazy.newUnits).toBeLessThan(registerCount(rig.entry))
        expect([...lazy.written.keys()].sort()).toEqual([...twin.written.keys()].sort())
    })

    test('a fault of the flush answers unknown to a verdict and fails the pass, and nothing is judged over a missing digest', async () => {
        const rig = lazyOf({ flush: true, throws: true })
        expect(rig.encoder.verdictOf(rig.slot)).toBe('unknown')
        expect(rig.encoder.contentVerdictOf(rig.slot)).toBe('unknown')
        expect(await rig.encoder.verdictOfYielding(rig.slot, noPause)).toBe('unknown')
        await expect(rig.encoder.plan(rig.db, { marked: new Set([rig.chaId]), modules: false, whole: false })).rejects.toThrow('the hash failed')
    })

    test('a character that is not named by the pass is not flushed', async () => {
        const rig = lazyOf({ flush: true })
        const plan = await rig.encoder.plan(rig.db, { marked: new Set(), modules: false, whole: false })
        expect(plan.encoded).not.toContain(rig.chaId)
        expect(rig.flushes).toEqual([])
    })
})

function registerCount(entry: ShardEntry): number {
    let count = 0
    registerEntityUnits(entry, () => { count++ })
    return count
}
