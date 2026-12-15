import { language } from '../../lang'
import { charMetaEntry, charMetaIndex, importMarker, setImportMarker } from '../characterMeta'
import type { ImportSource } from '../characterMeta'
import { findChaIdHolders } from '../process/coldCharacterRestore'
import { readColdStorageItem } from '../process/coldstorage.svelte'
import { planModulePresetImport, readModulePresets } from '../process/modulePresets'
import { matchesModuleRef } from '../process/moduleRefs'
import type { ModuleRefShape } from '../process/moduleRefs'
import { planPersonaSetImport, readPersonaModuleSets } from '../process/personaModuleSets'
import { readPluginStorageValue, readPluginUnitFromDb } from '../plugins/apiV3/pluginColdStorage'
import { isModuleStub } from '../storage/moduleStub'
import { getPageStorageMode } from '../storage/pageStorageMode'
import { getResidency } from '../storage/store2/residencyActive'
import { isSavingStopped } from '../globalApi.svelte'
import { ASSET_FOLDER_KEY } from '../studio/assets/assetOwnerKeys'
import { moduleSlotsWithId } from '../studio/edit/assetSetters'
import { DBState } from '../stores.svelte'
import { ownerAssetNames, planFolderImport, readAssetGod } from './assetGod'
import type { FolderImportPlan } from './assetGod'
import { planMemoImport, readCmv5 } from './cmv5'
import { findModuleManagerArgs, readGlobalPresets, readHiddenModules, readModuleManagerFolders, readPersonaModules } from './moduleManager'
import type { OwnerRef } from './ownerAccess'
import { applyAliasImport, planAliasImport, readPluginManagerAliases } from './pluginManager'
import type { RunDeps } from './run'
import { announcePluginMetaUnreadable } from '../plugins/pluginMeta'
import type { RisuModule } from '../process/modules'

/**
 * Whether a per-owner offer shows, and what it would import. Everything here reads: the live slot of that one owner and
 * plugin storage. An archived character or a module stub is never loaded for an offer, so it shows no folder offer.
 */

export type OwnerImportPlan =
    | { source: 'cmv5', memo: string | null, thumb: string | null }
    | { source: 'assetGod', folders: FolderImportPlan, thumbnail: string | null }

export type OfferState = 'hidden' | { importable: OwnerImportPlan }

/** The app can import at all: a store2 page whose saving is on, and a meta that can be written. */
function canImport(): boolean {
    return getPageStorageMode().kind === 'store2' && !isSavingStopped() && charMetaIndex(DBState.db).kind === 'readable'
}

function markerOpen(source: ImportSource): boolean {
    const current = importMarker(DBState.db, source)
    return current?.done === undefined && current?.dismissed === undefined
}

async function cmv5Offer(chaId: string): Promise<OfferState> {
    const read = await readCmv5()
    if ('error' in read) {
        return 'hidden'
    }
    let memo: string | null = null
    if (read.memos instanceof Map) {
        const text = read.memos.get(chaId)
        const plan = text === undefined ? null : planMemoImport(DBState.db, new Map([[chaId, text]]))
        memo = plan !== null && plan.write.length > 0 ? text ?? null : null
    }
    let thumb: string | null = null
    if (read.thumbs instanceof Map) {
        const data = read.thumbs.get(chaId)
        if (data !== undefined && data !== '' && charMetaEntry(DBState.db, chaId)?.thumb === undefined) {
            thumb = data
        }
    }
    return memo === null && thumb === null ? 'hidden' : { importable: { source: 'cmv5', memo, thumb } }
}

async function assetGodOffer(owner: OwnerRef): Promise<OfferState> {
    let slot: object
    let stored: unknown
    let isCharacter = false
    if (owner.kind === 'character') {
        const holders = findChaIdHolders(owner.chaId)
        if (holders.length !== 1) {
            return 'hidden'
        }
        const holder = DBState.db.characters[holders[0]]
        if (holder.coldstorage || holder.type === 'group' || holder.license === 'private') {
            return 'hidden'
        }
        slot = holder
        stored = holder.extentions?.[ASSET_FOLDER_KEY]
        isCharacter = true
    } else {
        const slots = moduleSlotsWithId(DBState.db.modules, owner.id)
        if (slots.length !== 1 || isModuleStub(slots[0].module)) {
            return 'hidden'
        }
        const module = slots[0].module as RisuModule
        slot = module
        stored = module[ASSET_FOLDER_KEY]
    }
    const read = readAssetGod(slot)
    if (read === 'absent' || read === 'unreadable') {
        return 'hidden'
    }
    const folders = planFolderImport(stored, ownerAssetNames(slot), read.folders)
    let thumbnail: string | null = null
    if (isCharacter && owner.kind === 'character' && read.thumbnail !== null && read.thumbnail !== 'unusable'
        && charMetaEntry(DBState.db, owner.chaId)?.thumb === undefined) {
        // CMv5's thumbnail comes first: when it has one for this character, AssetGod's is not offered.
        const cmv5 = await readCmv5()
        if (!('error' in cmv5) && !(cmv5.thumbs instanceof Map && (cmv5.thumbs.get(owner.chaId) ?? '') !== '')) {
            thumbnail = read.thumbnail
        }
    }
    return folders.ops.length === 0 && thumbnail === null ? 'hidden' : { importable: { source: 'assetGod', folders, thumbnail } }
}

/**
 * `hidden` unless the page can save, the meta is readable, the source has neither `done` nor `dismissed`, and this owner has
 * something to import. For `cmv5` the owner is a character; a module owner never shows a CMv5 offer.
 */
export async function offerState(source: ImportSource, owner: OwnerRef): Promise<OfferState> {
    if (!canImport() || !markerOpen(source)) {
        return 'hidden'
    }
    if (source === 'cmv5') {
        return owner.kind === 'character' ? cmv5Offer(owner.chaId) : 'hidden'
    }
    if (source === 'pluginManager' || source === 'moduleManager') {
        // Display names and module-manager data are not per owner: their pages ask `pluginManagerOfferState` and
        // `moduleManagerOfferState`.
        return 'hidden'
    }
    return assetGodOffer(owner)
}

/** The Plugins-page offer: `hidden`, or how many display names an import would write now. */
export type PluginManagerOffer = 'hidden' | { count: number }

/**
 * `hidden` unless the page can save, both metas are readable, no run or undo is in progress (`running`: the page passes the
 * run lock, which this module does not import so the offer stays light), the source has neither `done` nor `dismissed`, and
 * the plan writes at least one display name. The offer never sets `done`, so it shows again when a plugin-manager alias
 * exists and the fork has none; Not now ends it.
 */
export function pluginManagerOfferState(running = false): PluginManagerOffer {
    if (running || !canImport() || !markerOpen('pluginManager')) {
        return 'hidden'
    }
    const plan = planAliasImport(DBState.db, readPluginManagerAliases(DBState.db.plugins))
    return plan.unreadable || plan.write.length === 0 ? 'hidden' : { count: plan.write.length }
}

export type PluginManagerImportResult =
    | { status: 'busy' | 'cannot-import' | 'unreadable' | 'nothing' }
    | { status: 'imported', written: number, kept: number, shortened: number }

/**
 * The Import click of the Plugins-page offer. The run lock is checked at the click, not only when the offer was drawn
 * (the lock is not reactive), and the read, plan and write are one synchronous stretch. It never writes `done`; the Undo
 * toast reverts the written names only where they are unchanged.
 */
export async function importPluginManagerAliases(given?: RunDeps): Promise<PluginManagerImportResult> {
    // The run module is loaded before the stretch below: nothing awaits between the lock check and the write.
    const run = await import('./run')
    const deps = given ?? run.productionRunDeps()
    if (run.pluginImportRunning()) {
        const { alertNormal } = await import('../alert')
        alertNormal(language.pluginImportBusy)
        return { status: 'busy' }
    }
    if (!canImport()) {
        return { status: 'cannot-import' }
    }
    const applied = applyAliasImport(DBState.db, readPluginManagerAliases(DBState.db.plugins))
    if (applied.status === 'unreadable' || applied.status === 'invalid') {
        announcePluginMetaUnreadable()
        return { status: 'unreadable' }
    }
    if (applied.written.length === 0) {
        return { status: 'nothing' }
    }
    deps.commit.requestSaveNow()
    const { undoAction } = await import('./undo')
    await deps.postUndo({
        text: language.pluginImportImportedAliases(applied.written.length),
        actionLabel: language.uiCommon.undo,
        action: undoAction({ memos: [], thumbs: [], done: [], folders: [], aliases: applied.written }, deps),
    })
    return { status: 'imported', written: applied.written.length, kept: applied.kept, shortened: applied.shortened }
}

// ---- module-manager

const MM_HIDDEN_STORAGE_KEY = '__mm_disabledModules__'

/**
 * The plugin storage holding module-manager's hidden list, as the object `readHiddenModules` reads. A read that throws
 * rejects; the caller treats it as "cannot tell now".
 */
export async function readHiddenStorage(): Promise<unknown> {
    const read = getResidency() !== null ? readPluginUnitFromDb(() => DBState.db) : readColdStorageItem
    return { [MM_HIDDEN_STORAGE_KEY]: await readPluginStorageValue(DBState.db, MM_HIDDEN_STORAGE_KEY, read) }
}

export interface ModuleReferences {
    /** A loaded character, a chat of one, or a persona set names the module by id or namespace (MC-12135). */
    loadedUse(module: ModuleRefShape): boolean
    /**
     * Something would turn the module on once it is a row (MC-12138): the loaded names above, the integration string, the
     * presets that are phone or PC defaults, or an enabled id equal to its namespace. Its own id in `enabledModules` is
     * not counted, because the import removes that id with the row.
     */
    lowLevelInUse(module: ModuleRefShape): boolean
}

function addRefs(into: Set<string>, refs: readonly string[] | undefined): void {
    for (const ref of refs ?? []) {
        into.add(ref)
    }
}

/**
 * The reference sets the module-manager import judges by, read from the live database now. Archived characters are not
 * loaded and never read. `extra` adds what a plan would write and the database does not hold yet.
 */
export function moduleManagerReferences(extra: { personaRefs?: readonly string[], defaultRefs?: readonly string[] } = {}): ModuleReferences {
    const loaded = new Set<string>()
    addRefs(loaded, extra.personaRefs)
    for (const slot of DBState.db.characters) {
        if (slot.coldstorage) {
            continue
        }
        addRefs(loaded, slot.modules)
        for (const chat of slot.chats ?? []) {
            addRefs(loaded, chat.modules)
        }
    }
    const sets = readPersonaModuleSets(DBState.db.risutaniumPersonaModules)
    if (sets.kind === 'readable') {
        for (const set of sets.value.sets) {
            addRefs(loaded, set.modules)
        }
    }
    const other = new Set<string>()
    addRefs(other, extra.defaultRefs)
    for (const segment of (DBState.db.moduleIntergration ?? '').split(',')) {
        if (segment.trim() !== '') {
            other.add(segment.trim())
        }
    }
    const presets = readModulePresets(DBState.db.risutaniumModulePresets)
    if (presets.kind === 'readable') {
        for (const name of [presets.value.defaultMobile, presets.value.defaultDesktop]) {
            addRefs(other, presets.value.presets.find((preset) => preset.name === name)?.modules)
        }
    }
    const enabled = new Set<string>(DBState.db.enabledModules)
    return {
        loadedUse: (module) => matchesModuleRef(module, loaded),
        lowLevelInUse: (module) => matchesModuleRef(module, loaded) || matchesModuleRef(module, other) || (Boolean(module.namespace) && enabled.has(module.namespace as string)),
    }
}

/** What a module-manager import would write now. */
export type ModuleManagerOffer = 'hidden' | { presets: number, sets: number, modules: number, folderOwners: number }

/**
 * `hidden` unless the page can save, both metas are readable, no run or undo is in progress (`running`), the source has
 * neither `done` nor `dismissed`, and the plans write something. The counts are what the import would write now: presets and
 * persona sets from the writers' own plans, hidden modules no slot holds that are not low-level modules something names, and
 * resident modules whose folders the plan would change. It reads no module stub and copies no module body, and it never
 * sets `done`; Not now ends the offer.
 */
export async function moduleManagerOfferState(running = false): Promise<ModuleManagerOffer> {
    if (running || !canImport() || !markerOpen('moduleManager')) {
        return 'hidden'
    }
    let storage: unknown
    try {
        storage = await readHiddenStorage()
    } catch {
        return 'hidden'
    }
    // Nothing awaits from here on: the counts describe one state of the database.
    if (running || !canImport() || !markerOpen('moduleManager')) {
        return 'hidden'
    }
    const args = findModuleManagerArgs(DBState.db.plugins)
    const presets = args === null ? 'absent' : readGlobalPresets(args.globalPresets)
    const personas = args === null ? 'absent' : readPersonaModules(args.personaModules)
    const hidden = readHiddenModules(storage)
    const presetPlan = typeof presets === 'object' ? planModulePresetImport(DBState.db, presets.presets, presets.defaults) : null
    const personaPlan = typeof personas === 'object' ? planPersonaSetImport(DBState.db, personas.sets) : null
    const presetCount = presetPlan === null || presetPlan.unreadable ? 0 : presetPlan.write.length
    const setCount = personaPlan === null || personaPlan.unreadable ? 0 : personaPlan.write.length
    let modules = 0
    if (typeof hidden === 'object') {
        const references = moduleManagerReferences({
            personaRefs: personaPlan === null || personaPlan.unreadable ? [] : personaPlan.write.flatMap((set) => set.modules),
            defaultRefs: presetPlan === null || presetPlan.unreadable ? [] : presetPlan.defaultsSet.flatMap((set) => presetPlan.write.find((preset) => preset.name === set.name)?.modules ?? []),
        })
        for (const candidate of hidden.modules) {
            if (moduleSlotsWithId(DBState.db.modules, candidate.id).length === 0 && !(candidate.lowLevelAccess && references.lowLevelInUse(candidate))) {
                modules++
            }
        }
    }
    let folderOwners = 0
    for (const slot of DBState.db.modules) {
        if (isModuleStub(slot)) {
            continue
        }
        const folders = readModuleManagerFolders(slot)
        if (typeof folders !== 'string' && planFolderImport(slot[ASSET_FOLDER_KEY], ownerAssetNames(slot), folders).ops.length > 0) {
            folderOwners++
        }
    }
    return presetCount + setCount + modules + folderOwners === 0 ? 'hidden' : { presets: presetCount, sets: setCount, modules, folderOwners }
}

export type ModuleManagerImportResult = { status: 'busy' | 'cannot-import' } | { status: 'ran', report: import('./run').RunReport }

/**
 * The Import click of the Modules-page offer. The run lock is checked at the click, not only when the offer was drawn, and
 * the run is the module-manager phase alone, under the same lock, saving check and final notice as the Settings run.
 */
export async function importModuleManager(given?: RunDeps): Promise<ModuleManagerImportResult> {
    const run = await import('./run')
    if (run.pluginImportRunning()) {
        const { alertNormal } = await import('../alert')
        alertNormal(language.pluginImportBusy)
        return { status: 'busy' }
    }
    if (!canImport()) {
        return { status: 'cannot-import' }
    }
    return { status: 'ran', report: await run.runPluginImport({ only: 'moduleManager', deps: given }) }
}

/** Not now: records `dismissed` for this source only. */
export function dismiss(source: ImportSource): 'written' | 'unchanged' | 'unreadable' {
    return setImportMarker(DBState.db, source, 'dismissed', Date.now())
}
