/**
 * The rig the plugin-import suites share: `saveDb()` runs for real over an active store2 session whose store is an
 * in-memory backend, the module slots are a reactive `DBState`, the module loader and the residency's module verdict are
 * the real ones, and the tree was written by the real writer. A module stub is made the way the boot installs it
 * (`moduleStubOf(entry)`) and loaded through the production `loadModule` registered with `registerModuleLoader`. A mocked
 * success here is not evidence of native backend behaviour.
 *
 * A suite calls `installImportRigHooks()` once at its top level, after its own `vi.setConfig`, and then `startPage`.
 */
import { afterEach, beforeAll, beforeEach, vi } from 'vitest'
import { h } from 'src/ts/storage/tests/saveLoopMocks.svelte'
import { createWorldKit, settled, sleepReal, type World } from 'src/ts/storage/tests/saveLoopWorld'
import { startStore2, store2Boot, type Store2Kit, type Store2StartOptions } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall } from 'src/ts/storage/tests/store2/codecFixtures'
import { IDENTITY, moduleHandles } from 'src/ts/storage/store2/codec'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import { isModuleStub } from 'src/ts/storage/moduleStub'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import type { Database } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

export type Entry = Record<string, unknown>

const worlds = createWorldKit({
    parked: h.parked,
    getDb: () => h.db,
    setDb: (db) => { h.db = db },
    nextId: () => ++h.worldCount,
})

export interface Page {
    w: World
    k: Store2Kit
    /** The database the loop and the change effects read: a reactive proxy. */
    db: Entry
    flush(): void
    acquire: typeof import('src/ts/storage/store2/moduleAcquire').acquireModule
    loader: typeof import('src/ts/process/moduleLoader')
    holds: typeof import('src/ts/storage/store2/moduleHolds')
    ids: string[]
    handles: string[]
}

/** Registers the mocks and the loop clean-up every suite over the rig needs. */
export function installImportRigHooks(): void {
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
}

export interface PageOptions extends Partial<Store2StartOptions> {
    /** The database the page runs on, when it differs from the one the store was seeded from (archived characters are stubs in it). */
    live?: Database
    /** Runs after the page is arranged and before the loop starts. */
    beforeStart?: (page: Page) => void
}

export async function startPage(db: Database, options: PageOptions = {}): Promise<Page> {
    const { live, beforeStart, ...kitOptions } = options
    h.db = (live ?? db) as unknown as Entry
    // The real list derivation: only it opts into list versions, and a module stub is carried only then.
    const k = await startStore2({ db, lists: createListDerivation(), ...kitOptions })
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
    k.context.loadModuleStub = async (moduleId) => loader.loadModuleStubsOf(moduleId)
    const index = k.encoder.acknowledged().objects?.moduleIndex
    if (index === undefined) {
        throw new Error('The seeded tree holds no module index.')
    }
    const page: Page = {
        w, k, db: h.db, flush: flushSync, acquire: acquire.acquireModule, loader,
        holds: await import('src/ts/storage/store2/moduleHolds'),
        ids: index.entries.map(entry => entry.id), handles: moduleHandles(index.entries),
    }
    beforeStart?.(page)
    w.start()
    await sleepReal(150)
    return page
}

export const modulesOf = (page: Page): Entry[] => page.db.modules as Entry[]
export const charactersOf = (page: Page): Entry[] => page.db.characters as Entry[]
export const stubCountOf = (page: Page): number => modulesOf(page).filter(slot => isModuleStub(slot)).length

/** Turns module `index` into its recorded stub, its units without digests as a boot leaves them, and lets the loop settle. */
export async function stubOut(page: Page, index: number): Promise<void> {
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
    modulesOf(page)[index] = moduleStubOf(entry) as unknown as Entry
    page.flush()
    await settled(page.w)
}

/** The small profile with every module lorebook entry at the current book version, so loading a module repairs nothing. */
export function currentProfile(modules = 2): Database {
    const db = buildSmall(modules) as unknown as { modules: Array<{ lorebook: Array<{ bookVersion?: number }> }> }
    for (const module of db.modules) {
        for (const entry of module.lorebook) {
            entry.bookVersion = 2
        }
    }
    return db as unknown as Database
}

/**
 * Plugin entries the way plugin-manager and the app leave them in `db.plugins`: plugin-manager's own keys beside the
 * app's (`alias`, `displayOrder`, `__pmPresets__`, `argDescriptions`), its own entry with `realArg.global_presets` as a JSON
 * string, and an entry the app installed with none of them. `Epsilon` is the one a fork alias is set on by the tests.
 */
export function pluginManagerEntries(): Entry[] {
    const base = (name: string, over: Entry = {}): Entry => ({
        name, script: '// plugin', version: '3.0', arguments: { mode: ['a', 'b'] }, realArg: { mode: 'b' }, customLink: [], argMeta: {}, enabled: true, ...over,
    })
    return [
        base('Alpha', { displayName: 'Alpha Plugin', alias: 'Alpha (mine)', displayOrder: 0, __pmPresets__: [{ name: 'p', values: { mode: 'a' } }], argDescriptions: { mode: 'Pick a mode' } }),
        base('Beta', { alias: 'B'.repeat(60), displayOrder: 100 }),
        base('Gamma', { displayName: 'Gamma Display', alias: 'Gamma Display', displayOrder: 200 }),
        base('Delta', { alias: 'Tab\tAlias', displayOrder: 300 }),
        base('Epsilon', { alias: 'Epsilon from plugin-manager', displayOrder: 400 }),
        base('Plugin Manager', { displayOrder: 500, arguments: { global_presets: 'string' }, realArg: { global_presets: JSON.stringify([{ name: 'preset', values: { mode: 'a' } }]) } }),
        base('AppInstalled', { enabled: false }),
    ]
}
/**
 * The strings the display-name import shows, defined here only while the language table lacks them, so the suites that
 * assert on notice text run both before and after the table carries them. Tests read the text through `language`.
 */
export async function ensureAliasStrings(): Promise<Record<string, (...args: number[]) => string>> {
    const { language } = await import('src/lang')
    const table = language as unknown as Record<string, unknown>
    const strings: Record<string, unknown> = {
        pluginImportImportedAliases: (n: number) => `Imported ${n} ${n === 1 ? 'display name' : 'display names'}.`,
        pluginImportAliasesShortened: (n: number) => `${n} ${n === 1 ? 'display name was' : 'display names were'} cut to 50 characters.`,
        pluginImportReasonNamesUnreadable: 'saved display names can\'t be read',
        pluginImportReasonPluginNotFound: 'plugin not installed',
        pluginMetaUnreadable: 'Plugin display names are stored in a format this version can\'t edit. Nothing was changed.',
        pluginImportBusy: 'An import is already running.',
        pluginImportOfferPluginManager: (n: number) => `Plugin-manager has ${n} display ${n === 1 ? 'name' : 'names'} to import.`,
    }
    for (const [key, value] of Object.entries(strings)) {
        if (!(key in table)) {
            table[key] = value
        }
    }
    return table as Record<string, (...args: number[]) => string>
}