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

import { isStaticsNodeTracked } from 'src/ts/storage/dbWriteHook'
import type { Database } from 'src/ts/storage/database.svelte'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { resetStore2BootForTest, type Store2BootResult } from 'src/ts/storage/store2/bootActive'
import { CodecAssembleError, type PreviousEncoding } from 'src/ts/storage/store2/codec'
import { createMemoryPreviousHint } from 'src/ts/storage/store2/deferredPrevious'
import { previousOfTree, registerEntityUnits, type StoredTree } from 'src/ts/storage/store2/previousOfTree'
import { createResidency } from 'src/ts/storage/store2/residency'
import { getResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { getActiveStore2Save, resetStore2SaveForTest } from 'src/ts/storage/store2/saveActive'
import { createSaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { staticsWriteGeneration } from 'src/ts/storage/staticsWriteSignal'
import { resetRetainedForTest } from 'src/ts/process/coldRetained'
import { bootThroughDispatch, countedBackend, createClock, seedTree, testEnv, type CountedBackend } from '../store2SaveKit'
import { buildSmall, fakeLists, type Obj } from './codecFixtures'

/**
 * The boot with a deferred acknowledged encoding: the boot returns before it is built, the first consumer or trigger
 * builds it once, and the answers of that window are the answers of an eager build. A failed late build is refused at the
 * next boot through the device-local hint. Every case boots through the real dispatch over an in-memory backend; trees
 * come from the real writer, and only the failure of the build is injected. A passing case says nothing about a native store.
 */

type Plain = Record<string, unknown>

interface Profile {
    counted: CountedBackend
    manifestKey: string
}

async function profileOf(extra: Obj = {}): Promise<Profile> {
    const counted = countedBackend()
    const source = { ...(buildSmall(3) as unknown as Obj), ...extra } as unknown as Database
    ;(source as unknown as Obj).characterOrder = (source.characters as unknown as Plain[]).map(slot => slot.chaId)
    const seeded = await seedTree(counted.memory, JSON.parse(JSON.stringify(source)) as Database, testEnv(createClock(), 4242), fakeLists)
    counted.reset()
    return { counted, manifestKey: seeded.manifestKey }
}

function opened(result: Store2BootResult): Extract<Store2BootResult, { kind: 'store2' }> {
    if (result.kind !== 'store2') {
        throw new Error(`The boot answered ${result.kind}.`)
    }
    return result
}

function countingCompute(): { compute: (tree: StoredTree) => PreviousEncoding, count: () => number } {
    let runs = 0
    return {
        compute: (tree) => {
            runs += 1
            return previousOfTree(tree)
        },
        count: () => runs,
    }
}

function deferredOf() {
    const deferred = getActiveStore2Save()?.deferredPrevious
    if (deferred === undefined) {
        throw new Error('The page has no deferred encoding.')
    }
    return deferred
}

function resetPage(): void {
    resetStore2SaveForTest()
    resetResidencyForTest()
    resetStore2BootForTest()
    resetPageStorageModeForTests()
    resetRetainedForTest()
}

beforeEach(() => {
    vi.clearAllMocks()
    resetPage()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    resetPage()
    vi.restoreAllMocks()
})

describe('T1: the boot returns before the encoding is built', () => {
    test('the boot is pending with no build; one settle builds once and later forces reuse it', async () => {
        const profile = await profileOf({ archiveCharacters: false })
        const counted = countingCompute()

        const boot = await bootThroughDispatch(profile.counted.backend, { previousCompute: counted.compute })

        opened(boot.result)
        expect(deferredOf().state()).toBe('pending')
        expect(counted.count()).toBe(0)

        deferredOf().settle('frame')
        expect(counted.count()).toBe(1)
        expect(deferredOf().state()).toBe('ready')
        expect(getActiveStore2Save()?.encoder?.manifestKey).toBe(profile.manifestKey)
        expect(getActiveStore2Save()?.previous).toBeDefined()
        expect(counted.count()).toBe(1)
    })
})

/** The reference every window case compares with: the encoder and residency an eager boot would have built over the same tree. */
async function eagerReference(profile: Profile) {
    const read = await readTreeBytes(profile.counted.memory, profile.manifestKey)
    if (read.status !== 'ok') {
        throw new Error(`The seeded tree read ${read.status}.`)
    }
    const previous = previousOfTree(read.tree)
    const encoder = createSaveEncoder({
        previous, lists: fakeLists, env: testEnv(createClock(), 99),
        staticsWatch: { signal: staticsWriteGeneration, tracked: isStaticsNodeTracked },
    })
    const residency = createResidency({ backend: profile.counted.backend, context: { encoder, lists: fakeLists, env: testEnv(createClock(), 99) } })
    return { previous, encoder, residency }
}

describe('T3u: the first plan over the deferred encoding is the plan of an eager one', () => {
    test('a plan made with no earlier force equals the plan of an encoder built eagerly over the same tree', async () => {
        const profile = await profileOf({ archiveCharacters: false })
        const counted = countingCompute()
        const boot = await bootThroughDispatch(profile.counted.backend, { env: testEnv(createClock(), 99), previousCompute: counted.compute })
        const db = opened(boot.result).database
        const chaId = String((db.characters[0] as unknown as Plain).chaId)
        ;(db.characters[0] as unknown as Plain).personality = 'edited in the window'
        const reference = await eagerReference(profile)
        const request = { marked: new Set([chaId]), modules: false, whole: false }

        expect(counted.count()).toBe(0)
        const deferredPlan = await getActiveStore2Save()!.encoder!.plan(db, request)
        const eagerPlan = await reference.encoder.plan(db, request)

        expect(counted.count()).toBe(1)
        expect(deferredPlan.newUnits).toBe(eagerPlan.newUnits)
        expect(deferredPlan.written).toEqual(eagerPlan.written)
        expect(deferredPlan.carried.units).toBe(eagerPlan.carried.units)
        expect(deferredPlan.encoded).toEqual(eagerPlan.encoded)
        expect(deferredPlan.unchanged).toBe(eagerPlan.unchanged)
        expect(deferredPlan.written.size).toBeGreaterThan(0)
        expect(deferredPlan.encoded).toEqual([chaId])
    })
})

describe('T4: the window before the build answers as an eager boot does', () => {
    test('a stub loads ok with the eager entry, the verdict, stub and entry answers match, and the build ran once', async () => {
        const profile = await profileOf({ archiveCharacters: true })
        const counted = countingCompute()
        const boot = await bootThroughDispatch(profile.counted.backend, { env: testEnv(createClock(), 99), previousCompute: counted.compute })
        const db = opened(boot.result).database
        const slot = db.characters[0] as unknown as Plain & { coldstorage?: string }
        const u = String(slot.coldstorage)
        const reference = await eagerReference(profile)
        const residency = getResidency()!
        expect(counted.count()).toBe(0)

        const loaded = await residency.load(u)

        expect(loaded.status).toBe('ok')
        expect(loaded.status === 'ok' ? loaded.entry : null).toEqual(reference.residency.entryOf(u))
        expect(residency.entryOf(u)).toEqual(reference.residency.entryOf(u))
        // A stub names its chats by ids minted at each call, so what is compared is the part that names the stored entity.
        const { chats: stubChats, ...stub } = residency.stubFor(slot as never) ?? {}
        const { chats: referenceChats, ...referenceStub } = reference.residency.stubFor(slot as never) ?? {}
        expect(stub).toEqual(referenceStub)
        expect(Array.isArray(stubChats) ? stubChats.length : -1).toBe(Array.isArray(referenceChats) ? referenceChats.length : -2)
        expect(stub.coldstorage).toBe(u)
        expect(residency.verdict(slot as never)).toBe(reference.residency.verdict(slot as never))
        expect(residency.moduleEntryOf('absent#0')).toEqual(reference.residency.moduleEntryOf('absent#0'))
        expect(counted.count()).toBe(1)

        // The loaded entity's units now carry digests, so a pass over the unedited database writes none of them.
        const entry = residency.entryOf(u)!
        const identities: string[] = []
        registerEntityUnits(entry, (identity) => identities.push(identity))
        const plan = await getActiveStore2Save()!.encoder!.plan(db, { marked: new Set(), modules: true, whole: true })
        expect(identities.length).toBeGreaterThan(0)
        expect(identities.filter(identity => plan.written.has(identity))).toEqual([])
    })
})

describe('T7: a build that fails after the boot is refused at the next boot', () => {
    test('the failure answers fail-safe, flags the hint, and the next boot over the same tree stops as assemble-failed', async () => {
        const profile = await profileOf({ archiveCharacters: true })
        const hint = createMemoryPreviousHint()
        const failing = (tree: StoredTree): PreviousEncoding => {
            previousOfTree(tree)
            throw new CodecAssembleError('The order names an entity that no shard lists.')
        }
        const boot = await bootThroughDispatch(profile.counted.backend, { env: testEnv(createClock(), 99), previousCompute: failing, previousHint: hint })
        const db = opened(boot.result).database
        const slot = db.characters[0] as unknown as Plain & { coldstorage?: string }
        const residency = getResidency()!

        deferredOf().settle('frame')

        expect(deferredOf().state()).toBe('failed')
        expect(hint.get()).toBe(profile.manifestKey)
        const read = await residency.load(String(slot.coldstorage))
        expect(read.status).toBe('error')
        expect(read.status === 'error' ? read.kind : 'ok').toBeUndefined()
        expect(residency.verdict(slot as never)).toBe('unknown')

        resetStore2SaveForTest()
        resetResidencyForTest()
        resetStore2BootForTest()
        resetPageStorageModeForTests()
        const second = await bootThroughDispatch(profile.counted.backend, {
            env: testEnv(createClock(), 99), previousCompute: failing, previousHint: hint,
        })

        expect(second.result.kind).toBe('stopped')
        expect(second.blocked).toEqual(['assemble-failed'])
    })

    test('a hint that names this tree is cleared after the eager build succeeds', async () => {
        const profile = await profileOf({ archiveCharacters: false })
        const hint = createMemoryPreviousHint(profile.manifestKey)
        const counted = countingCompute()

        const boot = await bootThroughDispatch(profile.counted.backend, { previousCompute: counted.compute, previousHint: hint })

        opened(boot.result)
        expect(counted.count()).toBe(1)
        expect(hint.get()).toBeNull()
    })

    test('a hint that names another tree is removed and the boot defers', async () => {
        const profile = await profileOf({ archiveCharacters: false })
        const hint = createMemoryPreviousHint('some-other-manifest')
        const counted = countingCompute()

        const boot = await bootThroughDispatch(profile.counted.backend, { previousCompute: counted.compute, previousHint: hint })

        opened(boot.result)
        expect(hint.get()).toBeNull()
        expect(counted.count()).toBe(0)
    })
})
