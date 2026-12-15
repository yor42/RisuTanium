/**
 * The module-manager fixture the Track C suites share, built the way the producer leaves its data: the plugin entry comes
 * from the app's own header parser over a synthetic header (name and two argument lines, written here, not copied from any
 * plugin), and its two arguments are stored as JSON strings the way `setArgument` stores them (`realArg[k] = JSON.stringify`).
 * Hidden modules are full module objects split by the producer's partition (`const { enabled, ...rest } = module`) and stored
 * in plugin storage through the app's own writer. Every value is invented.
 */
import { vi } from 'vitest'
import { setImportMarker } from 'src/ts/characterMeta'
import type { PluginColdStorageDb } from 'src/ts/plugins/apiV3/pluginColdStorage'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RunDeps } from '../run'
import { currentProfile, startPage, type Entry, type Page } from './importRig.svelte'

export const mmAlerts = { normal: [] as string[], confirm: vi.fn(async () => false) }
/** The spy on `markBootWrite`; the real function still runs. */
export const mmBoot = { mark: vi.fn() }

/** Mocked before a page starts, so the module loader the page imports asks its questions through these. */
export function installMmMocks(): void {
    vi.doMock('src/ts/parser/parser.svelte', () => ({ hasher: (text: string) => text }))
    vi.doMock('src/ts/bootWindow', async () => {
        const actual = await vi.importActual<typeof import('src/ts/bootWindow')>('src/ts/bootWindow')
        return { ...actual, markBootWrite: () => { mmBoot.mark(); actual.markBootWrite() } }
    })
    mmAlerts.normal.length = 0
    vi.doMock('src/ts/alert', async () => {
        const actual = await vi.importActual<typeof import('src/ts/alert')>('src/ts/alert')
        return {
            ...actual,
            alertNormal: (message: string) => { mmAlerts.normal.push(message) },
            alertWait: (message: string) => ({ type: 'wait', msg: message }),
            alertToast: () => {},
            alertClear: () => {},
            alertError: () => {},
            alertMd: async () => {},
            waitAlert: async () => {},
            alertConfirm: mmAlerts.confirm,
        }
    })
}

const HEADER = '//@name module-manager\n//@api 3.0\n//@arg global_presets string\n//@arg persona_modules string\n'

export const PRESETS_ARG = {
    active: 'Night',
    defaultMobile: 'Light',
    defaultDesktop: null as string | null,
    lastDeviceType: 'mobile',
    presets: {
        '기본': [{ id: 'm-a', enabled: true, globalEnabled: true }, { id: 'm-b', enabled: true, globalEnabled: false }],
        Light: [{ id: 'm-b', enabled: true, globalEnabled: true }, { id: 'm-a', enabled: false, globalEnabled: false }, { id: 'm-gone', enabled: true, globalEnabled: true }, { id: 'm-hidden-ll5', enabled: true, globalEnabled: true }],
        Night: { moduleStates: { 'm-a': { enabled: true, displayOrder: 0 }, 'm-b': { enabled: false, displayOrder: 100 } }, globalEnabledIds: ['m-a'] },
    } as Record<string, unknown>,
}

export const PERSONAS_ARG = {
    'persona-uuid-1': ['m-a', 'm-b', 'm-hidden-ll3'],
    'persona-uuid-2': ['m-b', 'ns-p'],
    'persona-deleted': ['m-a'],
}

const lore = (): Entry => ({ key: 'k', comment: 'c', content: 'x', mode: 'normal', insertorder: 100, alwaysActive: false, selective: false, secondkey: '', bookVersion: 2, _id: 'lorebook_lm1_ab12cd' })

/** A full module object as module-manager holds it, then split by the producer's partition. */
export function hiddenModule(id: string, over: Entry = {}): Entry {
    const full: Entry = { id, name: `Hidden ${id}`, description: '', enabled: false, displayOrder: 300, lorebook: [lore()], regex: [], trigger: [], ...over }
    const { enabled: _enabled, ...rest } = full
    return rest
}

export interface MmOptions {
    /** Both device defaults, as module-manager had them when it switched by device. */
    both?: boolean
    /** One preset, `Light`, as both the phone and the PC default. */
    sameDefault?: boolean
    /** A fork preset named `light`, a fork persona set for persona-uuid-1 and a resident row `m-hidden`. */
    forkWins?: boolean
    /** A fork default phone preset. */
    forkDefaultMobile?: boolean
    /** A preset root of a shape this build cannot read. */
    unreadablePresets?: boolean
    /** A persona-set root of a shape this build cannot read. */
    unreadableSets?: boolean
    /** Number of extra hidden modules with the ids `bulk-<n>`. */
    bulk?: number
    /** Leave the other sources' markers open. */
    openMarkers?: boolean
    /** `m-hidden` carries a module-manager folder value this build cannot read. */
    badFolderOnHidden?: boolean
    /** The plugin never wrote its hidden-module list, so the key is absent the way the producer leaves it. */
    noHidden?: boolean
}

async function putStorage(db: Database, key: string, value: unknown): Promise<void> {
    const { writePluginStorageValue, writePluginUnitToDb } = await import('src/ts/plugins/apiV3/pluginColdStorage')
    const plugin = db as unknown as PluginColdStorageDb
    await writePluginStorageValue(plugin, () => plugin, key, value, writePluginUnitToDb(() => plugin), () => `unit-${key}`, true)
}

let pendingHidden: Entry[] | null = null

export const HIDDEN_KEY = '__mm_disabledModules__'
export const FOLDERS_KEY = '__mmAssetFolders__'

/** The module-manager folder value of module m-a: nested names, a missing parent and an orphan mapping. */
export function folderValue(): Entry {
    return {
        _folders: [{ id: 'f_lm1a', name: 'Scenes', order: 0 }, { id: 'f_lm1b', name: 'Scenes/Night', order: 1 }, { id: 'f_lm1c', name: 'Orphan/Deep', order: 2 }],
        _mapping: { bg1: 'f_lm1b', bg2: 'f_lm1a', bgX: 'f_dead' },
    }
}

/**
 * The profile F: modules m-a and m-b (renamed from the rig's seeded ones; m-a has assets and module-manager folders),
 * personas persona-uuid-1 and -2, a stale `m-hidden` in `enabledModules`, character 0 holding `m-hidden`, character 1 holding
 * `m-hidden-ll4` in its chat, and `moduleIntergration` naming `ns-ll`. The other sources' markers are `done` so only
 * module-manager can write or stop.
 */
export async function mmProfile(options: MmOptions = {}): Promise<Database> {
    const db = currentProfile(4) as unknown as Entry
    const modules = db.modules as Entry[]
    modules[0].id = 'm-a'
    modules[0].name = 'Module A'
    modules[0].assets = [['bg1', 'assets/bg1.png', 'png'], ['bg2', 'assets/bg2.png', 'png']]
    modules[0][FOLDERS_KEY] = folderValue()
    modules[1].id = 'm-b'
    modules[1].name = 'Module B'
    const personas = db.personas as Entry[]
    personas[0].id = 'persona-uuid-1'
    personas[1].id = 'persona-uuid-2'
    personas[1].name = 'Night Persona'
    const { parsePluginHeader, pluginEntryFromHeader } = await import('src/ts/plugins/pluginListMerge')
    const header = parsePluginHeader(HEADER)
    if ('error' in header) {
        throw new Error(header.error)
    }
    const entry = pluginEntryFromHeader(HEADER, header)
    const presets = structuredClone(PRESETS_ARG)
    if (options.both) {
        presets.defaultDesktop = '기본'
    }
    if (options.sameDefault) {
        presets.defaultDesktop = 'Light'
    }
    entry.realArg.global_presets = JSON.stringify(presets)
    entry.realArg.persona_modules = JSON.stringify(PERSONAS_ARG)
    ;(db.plugins as Entry[]).push(entry as unknown as Entry)
    const hidden = [
        hiddenModule('m-hidden', options.badFolderOnHidden ? { [FOLDERS_KEY]: 'not an object' } : {}),
        hiddenModule('m-hidden-ll', { lowLevelAccess: true, namespace: 'ns-ll' }),
        hiddenModule('m-hidden-ll2', { lowLevelAccess: true }),
        hiddenModule('m-hidden-ll3', { lowLevelAccess: true }),
        hiddenModule('m-hidden-ll4', { lowLevelAccess: true }),
        hiddenModule('m-hidden-ll5', { lowLevelAccess: true }),
        hiddenModule('m-hidden-ns', { namespace: 'ns-p' }),
    ]
    for (let at = 0; at < (options.bulk ?? 0); at++) {
        hidden.push(hiddenModule(`bulk-${at}`))
    }
    pendingHidden = options.noHidden ? null : hidden
    db.enabledModules = ['m-hidden']
    db.moduleIntergration = 'ns-ll'
    const characters = db.characters as Entry[]
    characters[0].modules = ['m-hidden']
    ;(characters[1].chats as Entry[])[0].modules = ['m-hidden-ll4']
    if (options.forkWins) {
        db.risutaniumModulePresets = { v: 1, presets: [{ name: 'light', modules: ['m-a'] }] }
        db.risutaniumPersonaModules = { v: 1, sets: [{ persona: 'persona-uuid-1', modules: ['m-b'] }] }
        modules.push({ ...hiddenModule('m-hidden'), name: 'Existing row' })
    }
    if (options.forkDefaultMobile) {
        db.risutaniumModulePresets = { v: 1, presets: [{ name: 'Mine', modules: ['m-b'] }], defaultMobile: 'Mine' }
    }
    if (options.unreadablePresets) {
        db.risutaniumModulePresets = { v: 2, presets: 'a shape from a later build' }
    }
    if (options.unreadableSets) {
        db.risutaniumPersonaModules = { v: 2, sets: 'a shape from a later build' }
    }
    if (!options.openMarkers) {
        for (const source of ['assetGod', 'cmv5', 'pluginManager'] as const) {
            setImportMarker(db as never, source, 'done', 1)
        }
    }
    return db as unknown as Database
}

export async function ready(db: Database): Promise<Page> {
    const { setPageStorageMode } = await import('src/ts/storage/pageStorageMode')
    setPageStorageMode({ kind: 'store2' })
    const page = await startPage(db)
    if (pendingHidden !== null) {
        // The module-manager list is written the way the plugin API writes it, on the running page and committed once.
        const wait = await import('../commitWait')
        const deps = wait.productionRunCommitDeps()
        const before = deps.getMarkCount()
        await putStorage(page.db as unknown as Database, HIDDEN_KEY, pendingHidden)
        pendingHidden = null
        page.flush()
        await wait.saveAndWait(deps, before, new AbortController().signal)
    }
    return page
}

export function depsOf(run: typeof import('../run'), over: Partial<RunDeps> = {}): RunDeps & { undo: ReturnType<typeof vi.fn> } {
    const undo = vi.fn()
    return { ...run.productionRunDeps(), postUndo: undo, ...over, undo }
}
