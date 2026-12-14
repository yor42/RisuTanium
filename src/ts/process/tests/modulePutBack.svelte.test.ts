/**
 * The module put-back engine over the real save loop and the real change effects: `saveDb()` runs for real over an
 * active store2 session whose store is an in-memory backend, the module slots are a reactive `DBState`, the module
 * loader and the residency's module verdict are the real ones, and the tree was written by the real writer. A loaded
 * module is made the way the boot and the loader make it (the recorded stub without digests, then loaded). A mocked
 * success here is not evidence of native backend behaviour.
 *
 * Labels: reproducer (fails against the named mutant), guard (passes before and after), diagnostic (settles a mechanism).
 * The new API is absent on the base, so no reproducer here has a base run; each names the rule whose removal turns it red.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, nextCommit, settled, sleepReal, until, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit, type Store2StartOptions } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { IDENTITY, moduleHandles } from 'src/ts/storage/store2/codec'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import { isModuleStub } from 'src/ts/storage/moduleStub'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import type { ModulePutBackOutcome } from 'src/ts/process/memory/modulePutBack'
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
    // The real effects: `saveLoopMocks.svelte.ts` replaces them, and an edit is noticed only by them.
    vi.doUnmock('src/ts/storage/dbChangeEffects.svelte')
    // The loader and the engine refresh the module screens after a swap.
    vi.doMock('src/ts/process/modules', () => ({
        moduleUpdate: vi.fn(async () => {}),
        refreshModules: vi.fn(),
        bumpModuleGui: vi.fn(),
    }))
    // The keep-set reads the selected chat the way a run does; the shared mock of this module has no such reader.
    vi.doMock('src/ts/storage/database.svelte', async () => {
        const { get } = await import('svelte/store')
        const stores = await import('src/ts/stores.svelte')
        const selectedCharacter = () => (stores.DBState.db as { characters?: Array<{ chats?: unknown[], chatPage: number }> }).characters?.[get(stores.selectedCharID)]
        return {
            getDatabase: () => h.db,
            setDatabase: vi.fn(),
            presetTemplate: { name: 'test-preset' },
            defaultSdDataFunc: vi.fn(() => ({})),
            appVer: 'test',
            appSubVer: 'test',
            getCurrentCharacter: () => selectedCharacter(),
            getCurrentChat: () => {
                const character = selectedCharacter()
                return character?.chats?.[character.chatPage]
            },
        } as unknown as typeof import('src/ts/storage/database.svelte')
    })
    // The undo of an import trashes characters through a module this suite never loads.
    vi.doMock('src/ts/characters', () => ({ trashImportedCharacters: vi.fn(() => 0) }))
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
    vi.unstubAllEnvs()
    worlds.parkAll()
    vi.doMock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
    vi.restoreAllMocks()
})

interface Page {
    w: World
    k: Store2Kit
    /** The database the loop and the change effects read: a reactive proxy. */
    db: Entry
    valveOutcomes: string[]
    flush(): void
    acquire: typeof import('src/ts/storage/store2/moduleAcquire').acquireModule
    register: typeof import('src/ts/storage/store2/moduleAcquire').registerModuleLoader
    loader: typeof import('src/ts/process/moduleLoader')
    engine: typeof import('src/ts/process/memory/modulePutBack')
    holds: typeof import('src/ts/storage/store2/moduleHolds')
    busy: typeof import('src/ts/process/memory/busyActions')
    origin: typeof import('src/ts/process/chatOrigin')
    undo: typeof import('src/ts/importUndo')
    selected: { set(index: number): void }
    ids: string[]
    handles: string[]
}

async function startPage(db: Database, options: Partial<Store2StartOptions> = {}): Promise<Page> {
    h.db = db as unknown as Entry
    // The real list derivation: only it opts into list versions, and a module stub is carried only then.
    const k = await startStore2({ db, lists: createListDerivation(), ...options })
    const w = await worlds.startWorld({ kind: 'tauri', startLoop: false, boot: store2Boot(k) })
    const stores = await import('src/ts/stores.svelte')
    const { flushSync } = await import('svelte')
    ;(stores.DBState as { db: unknown }).db = h.db
    h.db = (stores.DBState as { db: unknown }).db as Entry
    // The world's mock of the shared helpers has no persona reader; no persona here embeds a module.
    const util = await import('src/ts/util')
    vi.doMock('src/ts/util', () => ({ ...util, checkPersonaBinded: () => false }))
    const loader = await import('src/ts/process/moduleLoader')
    const acquire = await import('src/ts/storage/store2/moduleAcquire')
    acquire.registerModuleLoader(loader.loadModule)
    const valveOutcomes: string[] = []
    k.context.loadModuleStub = async (moduleId) => {
        const result = await loader.loadModuleStubsOf(moduleId)
        valveOutcomes.push(result.kind)
        return result
    }
    const index = k.encoder.acknowledged().objects?.moduleIndex
    if (index === undefined) {
        throw new Error('The seeded tree holds no module index.')
    }
    const engine = await import('src/ts/process/memory/modulePutBack')
    engine.resetModulePutBackForTest()
    w.start()
    await sleepReal(150)
    engine.startModulePutBack()
    return {
        w, k, db: h.db, valveOutcomes, flush: flushSync, acquire: acquire.acquireModule, register: acquire.registerModuleLoader, loader, engine,
        holds: await import('src/ts/storage/store2/moduleHolds'),
        busy: await import('src/ts/process/memory/busyActions'),
        origin: await import('src/ts/process/chatOrigin'),
        undo: await import('src/ts/importUndo'),
        selected: stores.selectedCharID,
        ids: index.entries.map(entry => entry.id), handles: moduleHandles(index.entries),
    }
}

const modules = (page: Page): Entry[] => page.db.modules as Entry[]
const characters = (page: Page): Entry[] => page.db.characters as Entry[]
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const stubCount = (page: Page): number => modules(page).filter(slot => isModuleStub(slot)).length

/** Turns module `index` into its recorded stub, its units without digests as a boot leaves them, and lets the loop settle. */
async function stubOut(page: Page, index: number): Promise<void> {
    const entry = page.k.residency.moduleEntryOf(page.handles[index])
    if (entry === null) {
        throw new Error('No entry for the module.')
    }
    for (const prefix of [IDENTITY.module, IDENTITY.alModule, IDENTITY.ilModule]) {
        const unit = page.k.encoder.acknowledged().units.get(`${prefix}${page.handles[index]}`)
        if (unit !== undefined) {
            delete unit.digest
        }
    }
    modules(page)[index] = moduleStubOf(entry) as unknown as Entry
    page.flush()
    await settled(page.w)
}

/** The module `index` loaded as a use loads it: from its stub, then released, so only the engine's rules keep it. */
async function load(page: Page, index: number): Promise<void> {
    await stubOut(page, index)
    const held = await page.acquire(page.ids[index])
    held?.release()
    page.flush()
    await settled(page.w)
}

/** An edit of an unrelated character: the commit it causes is the one the engine's fire follows. */
function touch(page: Page, text = 'touched'): void {
    const first = characters(page)[0]
    first.personality = text
    page.w.marks.markCharacterForSave(String(first.chaId))
    page.flush()
}

/** The small profile with every module lorebook entry at the current book version, so loading a module repairs nothing. */
function current(): Database {
    const db = buildSmall(2) as unknown as { modules: Array<{ lorebook: Array<{ bookVersion?: number }> }> }
    for (const module of db.modules) {
        for (const entry of module.lorebook) {
            entry.bookVersion = 2
        }
    }
    return db as unknown as Database
}

/** The promise's answer once it has one, else `pending`; the answer is read after the microtasks of the caller ran. */
async function answerOf(promise: Promise<ModulePutBackOutcome>): Promise<ModulePutBackOutcome | 'pending'> {
    let answer: ModulePutBackOutcome | 'pending' = 'pending'
    void promise.then((outcome) => { answer = outcome })
    await sleepReal(0)
    return answer
}

describe('a clean loaded module is put back', () => {
    test('T3-1 feature acceptance: swapped after the next commit; the slot is the boot stub; the next pass writes no module unit; a reload gives the same body', async () => {
        const page = await startPage(current())
        const original = plain(modules(page)[1])
        await load(page, 1)
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        const mark = page.k.memory.snapshot()
        await nextCommit(page.w, () => touch(page))
        expect(await outcome).toBe('swapped')
        page.flush()
        await settled(page.w)

        const entry = page.k.residency.moduleEntryOf(page.handles[1])
        expect(isModuleStub(modules(page)[1])).toBe(true)
        expect(plain(modules(page)[1])).toEqual(plain(moduleStubOf(entry!)))
        // The pass the swap causes carries the stub: no module, asset-list or inlay-list unit is written for it.
        expect(page.k.writtenSince(mark)).not.toContain('module')
        expect(page.valveOutcomes).toEqual([])
        expect(page.w.api.isSaveClean()).toBe(true)

        const again = await page.acquire(page.ids[1])
        expect(plain(again?.module)).toEqual(original)
        again?.release()
    })

    test('T3-2 diagnostic: the swap alone makes the next pass (the slot write marks the modules)', async () => {
        const page = await startPage(current())
        await load(page, 1)
        const reads = vi.spyOn(page.k.committer, 'readCommit')
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        const before = reads.mock.calls.length
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('swapped')
        page.flush()
        await until(() => reads.mock.calls.length > before, 'the pass the swap causes')
        await settled(page.w)
        expect(page.k.writtenSince(page.k.memory.snapshot())).toEqual([])
    })
})

describe('a module that is not provably the stored one stays loaded', () => {
    test('T3-3 failure (a): an edit not yet saved is never swapped and survives; once saved the module is put back (MC-10010)', async () => {
        const page = await startPage(current())
        await load(page, 1)
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        modules(page)[1].name = 'edited before the save'
        page.flush()
        page.engine.fireModulePutBackForTest()
        expect(await answerOf(outcome)).toBe('pending')
        expect(isModuleStub(modules(page)[1])).toBe(false)
        expect(modules(page)[1].name).toBe('edited before the save')

        // The commit lands the edit; the fire that follows it finds the module equal to the stored one.
        await nextCommit(page.w, () => page.flush())
        expect(await outcome).toBe('swapped')
        page.flush()
        await settled(page.w)
        const saved = (await page.k.saved()).modules as unknown as Entry[]
        expect(saved[1].name).toBe('edited before the save')
        expect(modules(page)[1].name).toBe('edited before the save')
        expect(isModuleStub(modules(page)[1])).toBe(true)
    })

    test('T3-8 dirty cap: a module that stays dirty is judged three times, then stays loaded with its edit', async () => {
        const page = await startPage(current())
        await load(page, 1)
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        modules(page)[1].name = 'never saved here'
        page.flush()
        page.engine.fireModulePutBackForTest()
        page.engine.fireModulePutBackForTest()
        expect(await answerOf(outcome)).toBe('pending')
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('dirty')
        expect(modules(page)[1].name).toBe('never saved here')
        expect(isModuleStub(modules(page)[1])).toBe(false)
    })

    test('T1-4 failure (c): a duplicate id and a stub no longer eligible stay loaded, and no edited stub is left to block module saves', async () => {
        const page = await startPage(current())
        await load(page, 1)
        await load(page, 2)
        // A second module holding the id of module 1.
        modules(page).push({ ...plain(modules(page)[1]), name: 'second holder of the id' })
        page.flush()
        expect(await page.engine.nominateModuleForPutBack(page.ids[1])).toBe('unprovable')

        // The acknowledged entry of module 2 lost its entry-fields tag: a stub of it could not be carried.
        const entry = page.k.residency.moduleEntryOf(page.handles[2])!
        entry.unit = entry.unit.slice(0, 3) as typeof entry.unit
        const outcome = page.engine.nominateModuleForPutBack(page.ids[2])
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('unprovable')

        expect(stubCount(page)).toBe(0)
        const mark = page.k.memory.snapshot()
        await nextCommit(page.w, () => {
            modules(page)[0].name = 'a later module edit'
            page.flush()
        })
        expect(page.k.writtenSince(mark)).toContain('module')
        expect(page.valveOutcomes).toEqual([])
    })

    test('T3-4 failure (b): a pass in flight across the swap commits and the next pass carries the stub', async () => {
        const gate: { release: () => void, held: Promise<void> | null } = { release: () => {}, held: null }
        const blocked = { count: 0 }
        const page = await startPage(current(), {
            hooks: { before: async (name) => { if (name === 'commitOrdinary' && gate.held !== null) { blocked.count += 1; await gate.held } } },
        })
        const original = plain(modules(page)[1])
        await load(page, 1)
        gate.held = new Promise<void>((resolve) => { gate.release = resolve })
        // The pass this edit starts is held at its write.
        modules(page)[0].name = 'edited while the write is held'
        page.flush()
        await until(() => blocked.count > 0, 'the pass to reach its commit')
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        page.engine.fireModulePutBackForTest()
        const answered = await answerOf(outcome)
        gate.held = null
        gate.release()
        await settled(page.w)
        // Whatever the verdict was while the attempt was in flight, the commit landed and nothing was refused or lost.
        expect(page.valveOutcomes).toEqual([])
        const saved = (await page.k.saved()).modules as unknown as Entry[]
        expect(saved[0].name).toBe('edited while the write is held')
        expect(answered).toBe('swapped')
        expect(isModuleStub(modules(page)[1])).toBe(true)
        const again = await page.acquire(page.ids[1])
        expect(plain(again?.module)).toEqual(original)
        again?.release()
    })
    test('T3-4 failure (b): while a save attempt of unknown outcome is pending, nothing is judged clean', async () => {
        const page = await startPage(current())
        await load(page, 1)
        modules(page)[0].name = 'edited by the attempt of unknown outcome'
        page.flush()
        await settled(page.w)
        // As the loop leaves it after a lost response: a built plan kept as pending.
        const { createKeyMint } = await import('src/ts/storage/store2/commit')
        const { seededEnv } = await import('src/ts/storage/tests/store2/codecFixtures')
        modules(page)[2].name = 'edit the attempt carries'
        const pass = await page.k.encoder.plan(page.db as unknown as Database, { marked: new Set(), modules: true, whole: false })
        const { mint } = createKeyMint(seededEnv(902), null)
        await pass.commitRequest().build({ mint, seq: 9000, now: 1_700_000_000_000 })
        pass.keepAsPending()
        expect(page.k.encoder.pendingKey).not.toBeNull()
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('unprovable')
        expect(isModuleStub(modules(page)[1])).toBe(false)
    })
})
describe('what a put-back keeps and what it defers', () => {
    test('T3-13 the swap records the stored retained-paths value, so a plugin write over the stub carries it (M3-13)', async () => {
        const page = await startPage(current())
        const writes = await import('src/ts/plugins/moduleStubWrite')
        await load(page, 1)
        expect(writes.retainedSourceOfStub(modules(page)[1])).toBeNull()
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('swapped')
        expect(writes.retainedSourceOfStub(modules(page)[1])).toEqual({})
    })

    test('T3-13 a present stored retained-paths value is the value recorded at the swap, taken from the verdict body and not from the stub (M3-13)', async () => {
        const seeded = current() as unknown as { modules: Entry[] }
        const retained = [['gone', 'assets/K.png']]
        seeded.modules[1].risutanium_asset_retained = retained
        const page = await startPage(seeded as unknown as Database)
        const writes = await import('src/ts/plugins/moduleStubWrite')
        await load(page, 1)
        expect(modules(page)[1].risutanium_asset_retained).toEqual(retained)
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('swapped')
        expect(isModuleStub(modules(page)[1])).toBe(true)
        // The stub holds no value; the record is what a later plugin write over it carries.
        expect(Object.hasOwn(modules(page)[1], 'risutanium_asset_retained')).toBe(false)
        expect(writes.retainedSourceOfStub(modules(page)[1])).toEqual({ risutanium_asset_retained: retained })
    })

    test('T3-15 the swapped slot is the stub minted from the acknowledged entry, an entry field this build does not derive included, and the next pass carries it (M1-6)', async () => {
        const page = await startPage(current())
        await load(page, 1)
        // As an entry a later build wrote: a field the slot derivation lacks.
        const entry = page.k.residency.moduleEntryOf(page.handles[1])! as unknown as Entry
        entry.futureEntryField = 'written by a later build'
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        const mark = page.k.memory.snapshot()
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('swapped')
        page.flush()
        await settled(page.w)
        const acknowledged = page.k.residency.moduleEntryOf(page.handles[1])!
        expect(plain(modules(page)[1])).toEqual(plain(moduleStubOf(acknowledged)))
        expect(modules(page)[1].futureEntryField).toBe('written by a later build')
        expect(page.k.writtenSince(mark)).not.toContain('module')
        expect(page.valveOutcomes).toEqual([])
        expect(page.w.api.isSaveClean()).toBe(true)
    })

    test('T3-11 a module whose stored unit is over 1 MB is not judged in the foreground; the quiet trigger judges it', async () => {
        const page = await startPage(current())
        await load(page, 1)
        const entry = page.k.residency.moduleEntryOf(page.handles[1])!
        entry.unit = [entry.unit[0], 2 * 1024 * 1024, ...entry.unit.slice(2)] as typeof entry.unit
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        page.engine.fireModulePutBackForTest()
        expect(await answerOf(outcome)).toBe('pending')
        page.engine.fireModulePutBackQuietForTest()
        expect(await answerOf(outcome)).not.toBe('pending')
    })

    test('T3-6 guard: an idle put-back starts no reload of a module the selection does not use, and a use loads it once', async () => {
        const page = await startPage(current())
        await load(page, 1)
        page.selected.set(0)
        page.engine.fireModulePutBackForTest()
        const loads = vi.spyOn(page.loader, 'loadModule')
        const ensure = await import('src/ts/process/moduleEnsure')
        ensure.ensureSelectedModules(true)
        expect(loads).not.toHaveBeenCalled()
        // A module a chat references is loaded back on demand through the ordinary path.
        const stubbed = modules(page).findIndex(slot => isModuleStub(slot))
        expect(stubbed).toBeGreaterThanOrEqual(0)
        const held = await page.acquire(String(modules(page)[stubbed].id))
        expect(isModuleStub(modules(page)[stubbed])).toBe(false)
        held?.release()
    })
})
describe('a module in use is never put back', () => {
    async function inUse(prepare: (page: Page, id: string) => void | Promise<void>, db: Database = current()): Promise<void> {
        const page = await startPage(db)
        await load(page, 1)
        await prepare(page, page.ids[1])
        expect(await page.engine.nominateModuleForPutBack(page.ids[1])).toBe('in-use')
        expect(isModuleStub(modules(page)[1])).toBe(false)
    }
    const chatOf = (page: Page, character: number, chat: number): Entry => ((characters(page)[character].chats as Entry[])[chat])

    test('T3-5 selected chat reference (M3-1/M3-2 family)', async () => {
        await inUse((page, id) => {
            characters(page)[0].chatPage = 0
            chatOf(page, 0, 0).modules = [id]
            page.selected.set(0)
        })
    })

    test('T3-5 namespace-only reference (M3-1)', async () => {
        const db = current() as unknown as { modules: Entry[] }
        db.modules[1].namespace = 'group-ns'
        await inUse((page) => {
            characters(page)[0].chatPage = 0
            chatOf(page, 0, 0).modules = ['group-ns']
            page.selected.set(0)
        }, db as unknown as Database)
    })

    test('T3-5 previous selection reference (M3-2)', async () => {
        await inUse((page, id) => {
            characters(page)[0].chatPage = 0
            chatOf(page, 0, 0).modules = [id]
            page.selected.set(0)
            page.selected.set(1)
        })
    })

    const threePersonas = () => [
        { personaPrompt: '', name: 'P', icon: '', id: 'pid-p' },
        { personaPrompt: '', name: 'Q', icon: '', id: 'pid-q' },
        { personaPrompt: '', name: 'R', icon: '', id: 'pid-r' },
    ]

    test('T6 selected persona set, unbound chat (reproducer)', async () => {
        await inUse((page, id) => {
            page.db.personas = threePersonas()
            page.db.selectedPersona = 1
            page.db.risutaniumPersonaModules = { v: 1, sets: [{ persona: 'pid-q', modules: [id] }] }
            characters(page)[0].chatPage = 0
            page.selected.set(0)
        })
    })

    test('T6 bound persona set on the selected chat (reproducer)', async () => {
        await inUse((page, id) => {
            page.db.personas = threePersonas()
            page.db.selectedPersona = 2
            page.db.risutaniumPersonaModules = { v: 1, sets: [{ persona: 'pid-p', modules: [id] }] }
            characters(page)[0].chatPage = 0
            chatOf(page, 0, 0).bindedPersona = 'pid-p'
            page.selected.set(0)
        })
    })

    test('T6 previous chat bound to P holds the module while the current chat is bound to Q and R is selected (reproducer, M28/M41)', async () => {
        await inUse((page, id) => {
            page.db.personas = threePersonas()
            page.db.selectedPersona = 2
            page.db.risutaniumPersonaModules = { v: 1, sets: [{ persona: 'pid-p', modules: [id] }] }
            characters(page)[0].chatPage = 0
            characters(page)[1].chatPage = 0
            chatOf(page, 0, 0).bindedPersona = 'pid-p'
            chatOf(page, 1, 0).bindedPersona = 'pid-q'
            page.selected.set(0)
            page.selected.set(1)
        })
    })

    test('T3-5 guard: global enabled list and integration string', async () => {
        await inUse((page, id) => { page.db.enabledModules = [id] })
        await inUse((page, id) => { page.db.moduleIntergration = `x, ${id}` })
    })

    test('T3-5 an open hold; after release the module is put back', async () => {
        const page = await startPage(current())
        await load(page, 1)
        const release = page.holds.holdModule(page.ids[1])
        expect(await page.engine.nominateModuleForPutBack(page.ids[1])).toBe('in-use')
        release()
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('swapped')
    })

    test.each([
        ['a plugin bridge call in flight (M3-7)', (page: Page) => page.busy.beginChokePoint('pluginBridge')],
        ['a busy action (isBusy)', (page: Page) => page.busy.beginBusy('import').end],
        ['a registered reply (M3-6)', (page: Page) => {
            const chaId = String(characters(page)[0].chaId)
            const chatId = String(chatOf(page, 0, 0).id)
            return page.origin.registerWork({ chaId, chatId }).end
        }],
    ])('T3-5 deferral: %s waits, then the module is put back', async (_name, begin) => {
        const page = await startPage(current())
        await load(page, 1)
        const end = begin(page) as () => void
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        page.engine.fireModulePutBackForTest()
        expect(await answerOf(outcome)).toBe('pending')
        expect(isModuleStub(modules(page)[1])).toBe(false)
        end()
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('swapped')
    })

    test('T2-2 a fire between the loader\'s install and the caller\'s continuation does not swap the module the caller was given', async () => {
        const page = await startPage(current())
        await stubOut(page, 1)
        let outcome: Promise<ModulePutBackOutcome> | null = null
        page.register(async (handle, signal) => {
            const loaded = await page.loader.loadModule(handle, signal)
            outcome = page.engine.nominateModuleForPutBack(page.ids[1])
            page.engine.fireModulePutBackForTest()
            return loaded
        })
        const got = await page.acquire(page.ids[1])
        expect(await outcome).toBe('in-use')
        expect(got?.module).toBe(modules(page)[1])
        expect(isModuleStub(modules(page)[1])).toBe(false)
        got?.release()
    })
})

describe('the idle trigger', () => {
    test('T3-7 a selection change offers the unused loaded modules; one swap per fire; all of them go in the end', async () => {
        const page = await startPage(current())
        const unused = modules(page).length
        page.selected.set(0)
        page.engine.fireModulePutBackForTest()
        expect(stubCount(page)).toBe(1)
        page.engine.fireModulePutBackForTest()
        expect(stubCount(page)).toBe(2)
        // The swaps' own passes commit and the commits fire the rest.
        page.flush()
        await until(() => stubCount(page) === unused, 'every unused module to be put back')
        await settled(page.w)
        expect(page.valveOutcomes).toEqual([])
    })

    test('T3-7 nothing is put back with archiving off, or at a format version below 5', async () => {
        const off = await startPage(current())
        off.db.archiveCharacters = false
        off.selected.set(0)
        off.engine.fireModulePutBackForTest()
        expect(stubCount(off)).toBe(0)
        expect(await off.engine.nominateModuleForPutBack(off.ids[1])).toBe('not-running')
        worlds.parkAll()

        const old = await startPage(current())
        old.db.formatversion = 4
        old.selected.set(0)
        old.engine.fireModulePutBackForTest()
        expect(stubCount(old)).toBe(0)
        expect(await old.engine.nominateModuleForPutBack(old.ids[1])).toBe('not-running')
    })

    test('MC-10015 a chat change within one character offers the modules of the chat left; the current and the previous chat keep theirs', async () => {
        const page = await startPage(current())
        const chats = characters(page)[0].chats as Entry[]
        chats.push({ ...plain(chats[0]), id: 'chat-third', name: 'third' })
        const [moduleA, moduleB, moduleC] = [page.ids[0], page.ids[1], page.ids[2]]
        chats[0].modules = [moduleA]
        chats[1].modules = [moduleB]
        chats[2].modules = [moduleC]
        characters(page)[0].chatPage = 0
        // Fires wait while the page is busy, so the three selections are all collected before any module goes.
        const busy = page.busy.beginBusy('import')
        page.selected.set(0)
        characters(page)[0].chatPage = 1
        page.flush()
        characters(page)[0].chatPage = 2
        page.flush()
        busy.end()
        for (let round = 0; round < 6; round++) {
            page.engine.fireModulePutBackForTest()
        }
        // A was left two chats ago and the fourth module is no chat's: both go. B is the previous chat and C the current one.
        expect(isModuleStub(modules(page)[0])).toBe(true)
        expect(isModuleStub(modules(page)[3])).toBe(true)
        expect(isModuleStub(modules(page)[1])).toBe(false)
        expect(isModuleStub(modules(page)[2])).toBe(false)
    })
})

describe('the undo of an import after a module was put back', () => {
    test('T3-14 end to end: the slot the import recorded was replaced by the swap, and Undo still removes the module', async () => {
        const page = await startPage(current())
        const stores = await import('src/ts/stores.svelte')
        page.db.enabledModules = []
        await load(page, 1)
        const record = page.undo.createUndoRecord()
        page.undo.recordCreated(record, { kind: 'module', slot: modules(page)[1] } as unknown as Parameters<typeof page.undo.recordCreated>[1])
        const before = modules(page).length
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('swapped')
        expect(modules(page).indexOf(record.modules[0].slot as unknown as Entry)).toBe(-1)
        expect((stores.DBState as { db: unknown }).db).toBe(record.root)
        const result = await page.undo.undoImport(record)
        expect(result).toEqual({ trashed: 0, removed: 1, missing: 0 })
        expect(modules(page)).toHaveLength(before - 1)
        expect(modules(page).some(slot => slot.id === page.ids[1])).toBe(false)
    })
})

describe('the module list a run reads', () => {
    test('T3-9 a swap refreshes the module screens in its own task, so the memo of getModules cannot answer the full object (M3-11)', async () => {
        const page = await startPage(current())
        const { refreshModules } = await import('src/ts/process/modules')
        await load(page, 1)
        const refreshes = vi.mocked(refreshModules)
        const before = refreshes.mock.calls.length
        const outcome = page.engine.nominateModuleForPutBack(page.ids[1])
        expect(refreshes.mock.calls.length).toBe(before)
        page.engine.fireModulePutBackForTest()
        expect(await outcome).toBe('swapped')
        expect(refreshes.mock.calls.length).toBe(before + 1)
    })
})
