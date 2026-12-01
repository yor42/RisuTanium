/**
 * The active preset's slot follows the working settings through the REAL store2 save loop (#150): `saveDb()` runs the
 * watcher and the pre-snapshot hook, and the stored `botPresets` are read back from the in-memory backend. Mocked store;
 * not native WebView evidence.
 *
 * Labels: T1, T3, T3b, T5 (the unlocked-edit step), T5a, T7 and T9 are reproducers (they fail with the hook a no-op); T4, T6,
 * T18 and the hook row are guards that may pass before and after (a write that must not happen, a throw that must not fail a pass).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, nextCommit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import type { Database } from 'src/ts/storage/database.svelte'

vi.setConfig({ testTimeout: 40_000 })

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

type Entry = Record<string, unknown>

beforeAll(() => {
    class FakeChannel {
        onmessage: ((event: { data: unknown }) => void) | null = null
        constructor(public name: string) { h.channels.push(this) }
        postMessage(data: unknown) { h.broadcasts.push(data) }
        close() {}
    }
    Object.defineProperty(window, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
    Object.defineProperty(globalThis, 'BroadcastChannel', { value: FakeChannel, configurable: true, writable: true })
})

beforeEach(() => {
    vi.clearAllMocks()
    h.broadcasts.length = 0
    h.channels.length = 0
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    vi.doUnmock('src/ts/storage/presetSlotSync.svelte')
    // The suite's shared stub of the database module has no preset builder, and the real module's import graph is the
    // whole app. This stand-in builds a slot from the working fields by the same key table the unit suite pins to the real
    // `savedPresetFor` (T16), and keeps a locked group's slot values as the real builder does.
    vi.doMock('src/ts/storage/database.svelte', async () => {
        const { PRESET_RECORD_FIELDS } = await import('src/ts/storage/store2/fastForward/records')
        const { lockedGroups } = await import('src/ts/storage/presetLocks')
        const renamed: Record<string, string> = { NAIsettings: 'NAISettings', presetRegex: 'regex', reasoningEffort: 'reasonEffort' }
        return {
            getDatabase: () => h.db,
            setDatabase: vi.fn(),
            presetTemplate: { name: 'test-preset' },
            defaultSdDataFunc: vi.fn(() => ({})),
            appVer: 'test',
            appSubVer: 'test',
            getCurrentCharacter: vi.fn(),
            savedPresetFor: (working: Entry, slot: Entry) => {
                const saved: Entry = { ...slot }
                for (const field of PRESET_RECORD_FIELDS) {
                    saved[renamed[field] ?? field] = JSON.parse(JSON.stringify(working[field] ?? null))
                }
                for (const group of lockedGroups(working as never)) {
                    for (const key of group.slotKeys) {
                        if (Object.hasOwn(slot, key)) {
                            saved[key] = slot[key]
                        } else {
                            delete saved[key]
                        }
                    }
                }
                return saved
            },
        } as unknown as typeof import('src/ts/storage/database.svelte')
    })
    vi.doMock('src/ts/stores.svelte', async () => {
        const { proxy } = await import('svelte/internal/client')
        const { writable } = await import('svelte/store')
        return {
            DBState: proxy({ db: {} as Entry }),
            selectedCharID: writable(-1),
            selIdState: { selId: -1 },
            alertStore: writable({ type: 'none', msg: '' }),
            MobileGUI: writable(false),
            botMakerMode: writable(false),
            loadedStore: writable(false),
            LoadingStatusState: { text: '' },
            ReloadGUIPointer: writable(0),
            bodyIntercepterStore: writable(null),
            savingStoppedReason: writable(''),
            frozenSaveKeysStore: writable([]),
        } as unknown as typeof import('src/ts/stores.svelte')
    })
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'debug').mockImplementation(() => { })
})

afterEach(() => {
    worlds.parkAll()
    vi.restoreAllMocks()
})

interface Page {
    w: World
    k: Store2Kit
    db: Entry
}

const presetsOf = (db: Entry): Entry[] => db.botPresets as Entry[]

/** Two or three presets with the ids the product mints; the working settings are those of preset 0, except where `arrange` says. */
function seedOf(): Database {
    const seed = buildSmall(2)
    presetsOf(seed as unknown as Entry).forEach((preset, index) => { preset.id = `preset-${index}` })
    return seed
}

async function startPage(arrange: (live: Entry) => void = () => {}): Promise<Page> {
    const seed = seedOf()
    const live = JSON.parse(JSON.stringify(seed)) as Entry
    const k = await startStore2({ db: seed })
    live.mainPrompt = 'working prompt'
    live.temperature = 70
    live.presetFieldLocks = []
    arrange(live)
    h.db = live
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    w.start()
    await sleepReal(150)
    await settled(w)
    return { w, k, db: h.db }
}

/** The slot `index` as the store holds it. */
async function stored(page: Page, index: number): Promise<Entry> {
    return ((await page.k.saved()).botPresets as unknown as Entry[])[index]
}

/**
 * Runs `action`, waits for the commit that follows and for the loop to go idle (the follow-up pass included). A page that
 * holds an unsavable item never reads clean, so those rows wait a fixed moment instead.
 */
async function commitAfter(page: Page, action: () => void, waitForIdle = true): Promise<void> {
    await nextCommit(page.w, action, waitForIdle)
    if (!waitForIdle) {
        await sleepReal(200)
    }
}

const plainCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

describe('the active preset slot follows the working settings through the save loop', () => {
    test('T1 an edit of the active preset is stored in its slot, in the same commit', async () => {
        const page = await startPage()
        await commitAfter(page, () => { page.db.mainPrompt = 'typed once' })
        expect((await stored(page, 0)).mainPrompt).toBe('typed once')
        expect((await stored(page, 1)).mainPrompt).toBe(presetsOf(page.k.seedDb as unknown as Entry)[1].mainPrompt)
    })

    test('T3 after a switch nothing is written to the slot in that pass, and a later edit is copied to the new active slot only', async () => {
        const page = await startPage()
        const slotOne = plainCopy(await stored(page, 1))
        const slotZero = plainCopy(await stored(page, 0))
        await commitAfter(page, () => {
            // What the switch does to the working settings: the target slot's values and its index.
            page.db.mainPrompt = slotOne.mainPrompt
            page.db.temperature = slotOne.temperature
            page.db.botPresetsId = 1
        })
        expect(await stored(page, 1)).toMatchObject({ mainPrompt: slotOne.mainPrompt, temperature: slotOne.temperature })
        expect((await stored(page, 0)).mainPrompt).toBe(slotZero.mainPrompt)
        await commitAfter(page, () => { page.db.jailbreak = 'after the switch' })
        expect((await stored(page, 1)).jailbreak).toBe('after the switch')
        expect((await stored(page, 0)).jailbreak).toBe(slotZero.jailbreak)
    })

    test('T3b an edit followed by a reorder in the same window lands at the new index', async () => {
        const page = await startPage()
        const listOps = await import('src/ts/storage/presetListOps')
        const other = plainCopy(await stored(page, 1))
        await commitAfter(page, () => {
            page.db.mainPrompt = 'edited before the reorder'
            listOps.movePresetById(page.db as never, 'preset-0', 2)
        })
        const list = (await page.k.saved()).botPresets as unknown as Entry[]
        const at = list.findIndex((slot) => slot.id === 'preset-0')
        expect(list[at].mainPrompt).toBe('edited before the reorder')
        expect(list.find((slot) => slot.id === 'preset-1')).toMatchObject({ mainPrompt: other.mainPrompt })
    })

    test('T4 an active index of -1 stores no copy of the edit and appends nothing', async () => {
        const page = await startPage()
        const before = plainCopy((await page.k.saved()).botPresets)
        await commitAfter(page, () => { page.db.botPresetsId = -1 })
        await commitAfter(page, () => { page.db.mainPrompt = 'edit with no active preset' })
        expect(plainCopy((await page.k.saved()).botPresets)).toEqual(before)
    })

    test('T5 a sampling edit while locked is not stored; after the unlock it still is not; an unlocked edit then is', async () => {
        const page = await startPage((live) => { presetsOf(live)[0].temperature = 100 })
        await commitAfter(page, () => { page.db.presetFieldLocks = ['sampling'] })
        await commitAfter(page, () => { page.db.temperature = 80 })
        expect((await stored(page, 0)).temperature).toBe(100)
        await commitAfter(page, () => { page.db.presetFieldLocks = [] })
        expect((await stored(page, 0)).temperature).toBe(100)
        await commitAfter(page, () => { page.db.temperature = 95 })
        expect((await stored(page, 0)).temperature).toBe(95)
    })

    test('T5a an unlocked mainPrompt edit stores only mainPrompt in the slot', async () => {
        const page = await startPage((live) => { presetsOf(live)[0].temperature = 100 })
        const before = plainCopy(await stored(page, 0))
        await commitAfter(page, () => { page.db.mainPrompt = 'only this' })
        const after = plainCopy(await stored(page, 0))
        expect({ ...after, mainPrompt: before.mainPrompt }).toEqual(before)
        expect(after.mainPrompt).toBe('only this')
    })

    test('T6 the follow-up pass after a slot write writes no unit', async () => {
        const page = await startPage()
        await commitAfter(page, () => { page.db.mainPrompt = 'once' })
        const mark = new Map(page.k.memory.snapshot())
        await commitAfter(page, () => { page.w.api.requestSaveNow() })
        expect(page.k.writtenSince(mark)).toEqual([])
    })

    test('T7 a bigint in ooba: only the edited key is stored, the slot keeps its ooba, and the verdict is unsavable', async () => {
        const page = await startPage((live) => { presetsOf(live)[0].ooba = { a: 1 } })
        const { productionPresetAckSubject } = await import('src/ts/studio/edit/saveAck.svelte')
        const subject = productionPresetAckSubject()
        if (subject.kind !== 'preset') {
            throw new Error('not a preset subject')
        }
        const verdict = await new Promise<string>((resolve) => {
            page.w.api.afterNextSaveCommit(() => { resolve(subject.verdict('preset-0')) })
            page.db.ooba = 10n
            page.db.mainPrompt = 'edited next to a bad value'
        })
        expect(verdict).toBe('unsavable')
        await sleepReal(200)
        const slot = await stored(page, 0)
        expect(slot.mainPrompt).toBe('edited next to a bad value')
        expect(slot.ooba).toEqual({ a: 1 })
    })

    test('T9 a bad value in another preset holds the list; the edit is stored once that preset is repaired', async () => {
        const page = await startPage()
        const before = (await stored(page, 0)).mainPrompt
        presetsOf(page.db)[1].temperature = 10n
        await commitAfter(page, () => { page.db.mainPrompt = 'edited while carried' }, false)
        expect((await stored(page, 0)).mainPrompt).toBe(before)
        await commitAfter(page, () => { presetsOf(page.db)[1].temperature = 99 })
        expect((await stored(page, 0)).mainPrompt).toBe('edited while carried')
    })

    test('T18 a working value set equal to the slot value, then a plugin writing the slot, keeps the plugin value', async () => {
        const page = await startPage((live) => { presetsOf(live)[0].temperature = 100 })
        await commitAfter(page, () => { page.db.temperature = 100 })
        await commitAfter(page, () => { presetsOf(page.db)[0].temperature = 55 })
        expect((await stored(page, 0)).temperature).toBe(55)
    })

    test('hook a hook that throws never fails the pass: the commit lands and the working edit is stored', async () => {
        vi.doMock('src/ts/storage/presetSlotSync.svelte', () => ({
            syncActivePresetSlot: () => { throw new Error('hook') },
            watchActivePreset: () => {},
            slotRefused: () => false,
            setActiveSlotWriteHandler: () => {},
        }))
        const page = await startPage()
        await commitAfter(page, () => { page.db.mainPrompt = 'typed' })
        expect((await page.k.saved()).mainPrompt).toBe('typed')
    })
})
