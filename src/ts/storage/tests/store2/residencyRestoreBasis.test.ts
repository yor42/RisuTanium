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
import { resetStore2BootForTest, type Store2BootResult } from 'src/ts/storage/store2/bootActive'
import { chatSig, previousFrom, type ChatCarryEntry } from 'src/ts/storage/store2/codec'
import { keyOfRef, type ShardEntry } from 'src/ts/storage/store2/format'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import { createResidency, type Residency, type ResidencyRead } from 'src/ts/storage/store2/residency'
import { getResidency, registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { createSaveEncoder, type SaveEncoder, type SavePlan } from 'src/ts/storage/store2/saveEncoder'
import { getActiveStore2Save, resetStore2SaveForTest } from 'src/ts/storage/store2/saveActive'
import type { FlaggedLeaf } from 'src/ts/storage/store2/treeBytes'
import { restoreColdCharacter } from 'src/ts/process/coldCharacterRestore'
import { resetRetainedForTest } from 'src/ts/process/coldRetained'
import { bootThroughDispatch, countedBackend, createClock, seedTree, testEnv, type CountedBackend } from '../store2SaveKit'
import { buildSmall, chat, message, mulberry32, prosePool, type Obj } from './codecFixtures'

/**
 * Restore provenance: a character restored from the units of its acknowledged entry takes the view basis of that entry
 * in the step that installs it, and only then. Every case boots through the real dispatch over an in-memory backend, so
 * a pass says nothing about the real stores. A grant is judged by what the next pass does with the character: a basis
 * lets a view-only pass write it from its acknowledged entry (`viewed`) and a narrowed pass carry its unread chats; no
 * basis encodes it whole (`encoded`). Titles starting `guard:` hold before and after the change.
 */

type Plain = Record<string, unknown>
type Okay = Extract<ResidencyRead, { status: 'ok' }>

const CHATS = 6

interface Profile {
    counted: CountedBackend
    entries: ShardEntry[]
}

/** Seeds a profile that archives its characters; `edit` runs over the plain characters before they are stored. */
async function profileOf(edit: (characters: Plain[]) => void = () => { }, count = 3): Promise<Profile> {
    const counted = countedBackend()
    const source = { ...(buildSmall(count) as unknown as Obj), archiveCharacters: true } as unknown as Database
    edit(source.characters as unknown as Plain[])
    ;(source as unknown as Obj).characterOrder = (source.characters as unknown as Plain[]).map(slot => slot.chaId)
    const seeded = await seedTree(counted.memory, JSON.parse(JSON.stringify(source)) as Database, testEnv(createClock(), 4242), createListDerivation())
    counted.reset()
    const entries = (previousFrom(seeded.tree).objects?.shards ?? []).flatMap(shard => shard.entries)
    return { counted, entries }
}

function opened(result: Store2BootResult): Extract<Store2BootResult, { kind: 'store2' }> {
    if (result.kind !== 'store2') {
        throw new Error(`The boot answered ${result.kind}.`)
    }
    return result
}

interface Page {
    profile: Profile
    database: Database
    encoder: SaveEncoder
    residency: Residency
    memo: WeakMap<object, ChatCarryEntry>
    /** The chaId of the first character of the list (the one `edit` shapes), the one every case restores. */
    chaId: string
}

/**
 * A booted page over an archived profile. `own` swaps the dispatch's deferred encoder and residency for plain ones over
 * the same acknowledged encoding, with the carry memo injected and every chat its own key: the seam the narrowed rows read
 * (a plain object has no state-patch record to key by).
 */
async function pageOf(options: { own?: boolean, edit?: (characters: Plain[]) => void } = {}): Promise<Page> {
    const profile = await profileOf(options.edit)
    const boot = await bootThroughDispatch(profile.counted.backend, { lists: createListDerivation() })
    const database = opened(boot.result).database
    ;(DBState as { db: unknown }).db = database
    const context = getActiveStore2Save()
    if (context === null || context.encoder === undefined) {
        throw new Error('No save context.')
    }
    const memo = new WeakMap<object, ChatCarryEntry>()
    let encoder = context.encoder
    let residency = getResidency()
    if (options.own === true || residency === null) {
        // The residency does not exist yet when the encoder is made, as in the dispatch: the flush port is late-bound.
        let own: Residency | null = null
        encoder = createSaveEncoder({
            previous: context.encoder.acknowledged(), lists: context.lists, ...(context.env === undefined ? {} : { env: context.env }), carryMemo: memo, chatKeyOf: one => one,
            flushDigests: u => own?.flush(u),
        })
        residency = createResidency({ backend: profile.counted.backend, context: { lists: context.lists, env: context.env, encoder } })
        own = residency
        registerResidency(residency)
    }
    return { profile, database, encoder, residency, memo, chaId: String((database.characters as unknown as Plain[])[0].chaId) }
}

function charactersOf(page: Page): Plain[] {
    return page.database.characters as unknown as Plain[]
}

function slotOf(page: Page, chaId = page.chaId): Plain {
    const slot = charactersOf(page).find(candidate => candidate.chaId === chaId)
    if (slot === undefined) {
        throw new Error(`No slot ${chaId}.`)
    }
    return slot
}

function entryOf(page: Page, chaId = page.chaId): ShardEntry {
    const entry = page.profile.entries.find(candidate => candidate.chaId === chaId)
    if (entry === undefined) {
        throw new Error(`No entry ${chaId}.`)
    }
    return entry
}

/** The real restore of the stub of `chaId`, as the page's own install runs it. */
async function restore(page: Page, chaId = page.chaId): Promise<void> {
    const outcome = await restoreColdCharacter(slotOf(page, chaId) as never, { byChaId: true, quiet: true })
    expect(outcome.status).toBe('restored')
    expect(slotOf(page, chaId).coldstorage).toBeUndefined()
}

/**
 * Installs the character of a read the test shaped, in the step that `restoreOnce` installs one: the slot is assigned and
 * `installed` runs with no await between. The shaped read is what the residency vouches for.
 */
async function install(page: Page, shape: (read: Okay) => Okay = read => read, chaId = page.chaId): Promise<Okay> {
    const entry = entryOf(page, chaId)
    const read = await page.residency.readCharacter(entry.u)
    if (read.status !== 'ok') {
        throw new Error('The unit did not read.')
    }
    const shaped = shape(read)
    const characters = charactersOf(page)
    characters[characters.findIndex(candidate => candidate.chaId === chaId)] = read.value.character as unknown as Plain
    page.residency.installed(shaped)
    return shaped
}

/** A pass that names `chaId` as view-only and nothing else. */
function viewPass(page: Page, chaId = page.chaId, extra: { viewBasisReset?: boolean } = {}): Promise<SavePlan> {
    return page.encoder.plan(page.database, { marked: new Set(), viewOnly: new Set([chaId]), modules: false, whole: false, ...extra })
}

async function commit(page: Page, plan: SavePlan, how: 'acknowledge' | 'pending' = 'acknowledge'): Promise<void> {
    const committer = getActiveStore2Save()?.session.committer
    if (committer === null || committer === undefined) {
        throw new Error('No committer.')
    }
    const result = await committer.commit(await committer.readCommit(), plan.commitRequest())
    expect(result.status).toBe('committed')
    if (how === 'acknowledge') {
        plan.acknowledge()
    } else {
        plan.keepAsPending()
    }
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

describe('T-B1: the first pass after a restore is view-only', () => {
    test('a restored character is written from its acknowledged entry, never encoded whole, and the save equals the live character', async () => {
        const page = await pageOf()
        await restore(page)

        const first = await viewPass(page)

        expect(first.viewed).toContain(page.chaId)
        expect(first.encoded).not.toContain(page.chaId)
        expect(first.unchanged).toBe(true)

        // The view state is what a first visit changes: it is written from the entry plus the live view fields.
        const slot = slotOf(page)
        slot.chatPage = Number(slot.chatPage ?? 0) + 1
        const second = await viewPass(page)
        expect(second.viewed).toContain(page.chaId)
        expect(second.encoded).not.toContain(page.chaId)
        expect(second.unchanged).toBe(false)
        await commit(page, second)
        expect(page.encoder.verdictOf(slot as unknown as character)).toBe('clean')
    })

    test('guard: a character that was never restored is a stub and is carried, not viewed or encoded', async () => {
        const page = await pageOf()

        const plan = await viewPass(page)

        expect(plan.viewed).not.toContain(page.chaId)
        expect(plan.encoded).not.toContain(page.chaId)
    })
})

describe('T-B2..T-B5: no grant unless the read is exactly the acknowledged entry', () => {
    test('guard: an installed read that is the entry is granted', async () => {
        const page = await pageOf()
        await install(page)

        const plan = await viewPass(page)

        expect(plan.viewed).toContain(page.chaId)
    })

    test('T-B2 an alternative the read dropped means no grant: the character is encoded whole', async () => {
        const page = await pageOf()
        await install(page, read => ({ ...read, droppedAlt: [{ key: 'dropped' } as unknown as FlaggedLeaf] }))

        const plan = await viewPass(page)

        expect(plan.viewed).not.toContain(page.chaId)
        expect(plan.encoded).toContain(page.chaId)
    })

    test('T-B2 a unit of the entry whose bytes the read does not hold means no grant', async () => {
        const page = await pageOf()
        const entry = entryOf(page)
        const absent = keyOfRef(entry.chats[0].core)
        await install(page, read => ({ ...read, source: { get: key => key === absent ? undefined : read.source.get(key) } }))

        const plan = await viewPass(page)

        expect(plan.viewed).not.toContain(page.chaId)
        expect(plan.encoded).toContain(page.chaId)
    })

    test('T-B3 an entry that is not the acknowledged one, or names another entity, is refused', async () => {
        const page = await pageOf()
        const entry = entryOf(page)
        expect(page.encoder.grantRestoreBasis?.(entry.u, { ...entry, name: `${entry.name} moved on` }, true)).toBe(false)
        expect(page.encoder.grantRestoreBasis?.(entry.u, { ...entry, chaId: 'another-id' }, true)).toBe(false)
        expect(page.encoder.grantRestoreBasis?.('another-entity', entry, true)).toBe(false)
        expect(page.encoder.grantRestoreBasis?.(entry.u, entry, true)).toBe(true)
    })

    test('T-B4 a split core means no grant: the view state lives in the core, so the character is encoded whole', async () => {
        const page = await pageOf({ edit: (characters) => { characters[0].chatPage = -5 } })
        await install(page)
        slotOf(page).chatPage = 3

        const plan = await viewPass(page)

        expect(plan.viewed).not.toContain(page.chaId)
        expect(plan.encoded).toContain(page.chaId)
        expect(page.encoder.grantRestoreBasis?.(entryOf(page).u, entryOf(page), false)).toBe(false)
    })

    test('T-B5 an attempt of unknown outcome that is pending means no grant', async () => {
        const page = await pageOf()
        const pending = await page.encoder.plan(page.database, { marked: new Set(), modules: true, whole: true })
        await commit(page, pending, 'pending')
        expect(page.encoder.pendingKey).not.toBeNull()

        expect(page.encoder.grantRestoreBasis?.(entryOf(page).u, entryOf(page), true)).toBe(false)
    })

    test('T-B7 a pass in flight whose list held the stub drops the grant when it is acknowledged', async () => {
        const page = await pageOf()
        const inFlight = await page.encoder.plan(page.database, { marked: new Set(), modules: false, whole: false })
        await install(page)
        await commit(page, inFlight)

        const plan = await viewPass(page)

        expect(plan.viewed).not.toContain(page.chaId)
        expect(plan.encoded).toContain(page.chaId)
    })
})

describe('T-B6, T-B8, T-B9: a change after the grant is still saved, and a taint still drops it', () => {
    test('T-B8 a marked change to a restored character is encoded and saved equal to the live character', async () => {
        const page = await pageOf()
        await restore(page)
        const slot = slotOf(page)
        slot.description = 'filled in by the format update after the install'

        const plan = await page.encoder.plan(page.database, { marked: new Set([page.chaId]), modules: false, whole: false })

        expect(plan.encoded).toContain(page.chaId)
        expect(plan.unchanged).toBe(false)
        await commit(page, plan)
        expect(page.encoder.verdictOf(slot as unknown as character)).toBe('clean')
    })

    test('T-B9 a view-evidence taint drops the grant: the character is encoded whole (MC-11714 pin)', async () => {
        const page = await pageOf()
        await restore(page)

        const plan = await viewPass(page, page.chaId, { viewBasisReset: true })

        expect(plan.viewed).not.toContain(page.chaId)
        expect(plan.encoded).toContain(page.chaId)
    })

    test('guard: the basis outlives an unrelated acknowledged pass that carries the character', async () => {
        const page = await pageOf()
        await restore(page)
        const other = charactersOf(page).find(candidate => candidate.chaId !== page.chaId)?.chaId as string
        await restore(page, other)
        const otherSlot = slotOf(page, other)
        otherSlot.description = 'edited'
        await commit(page, await page.encoder.plan(page.database, { marked: new Set([other]), modules: false, whole: false }))

        const plan = await viewPass(page)

        expect(plan.viewed).toContain(page.chaId)
    })
})

describe('T-S9: the first edit after a restore is a narrowed pass', () => {
    function readsOf(page: Page): { counts: number[], edited: object } {
        const chats = slotOf(page).chats as Plain[]
        const counts = chats.map(() => 0)
        chats.forEach((one, index) => {
            const name = one.name
            Object.defineProperty(one, 'name', { configurable: true, enumerable: true, get: () => { counts[index] += 1; return name } })
        })
        return { counts, edited: chats[2] }
    }

    const sixChats = (characters: Plain[]): void => {
        const rng = mulberry32(5)
        const pool = prosePool(rng, 20, 100, 300)
        characters[0].chats = Array.from({ length: CHATS }, (_, c) => chat(rng, c, Array.from({ length: 3 }, (_, m) => message(rng, pool, m, 150))))
    }

    test('after one whole verdict, a proxy edit of one chat reads that chat and carries the other five', async () => {
        const page = await pageOf({ own: true, edit: sixChats })
        await restore(page)
        const slot = slotOf(page)
        expect(page.encoder.verdictOf(slot as unknown as character)).toBe('clean')
        const { counts, edited } = readsOf(page)
        expect(counts.every(count => count === 0)).toBe(true)
        const held = page.encoder.acknowledged().objects?.shards?.flatMap(shard => shard.entries).find(one => one.chaId === page.chaId)
        expect(held?.chats).toHaveLength(CHATS)
        ;(slot.chats as Plain[]).forEach((one, index) => {
            expect(page.memo.get(one)?.sig, `chat ${index}`).toBe(chatSig(held!.chats[index]))
        })

        const plan = await page.encoder.plan(page.database, {
            marked: new Set([page.chaId]), modules: false, whole: false,
            chatKeyOf: one => one, narrow: new Map([[page.chaId, { mustRead: (one: object) => one === edited }]]),
        })

        expect(plan.encoded).toContain(page.chaId)
        expect(counts.filter(count => count > 0)).toHaveLength(1)
        expect(counts[2]).toBeGreaterThan(0)
    })
})
