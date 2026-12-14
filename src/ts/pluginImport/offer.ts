import { language } from '../../lang'
import { charMetaEntry, charMetaIndex, importMarker, setImportMarker } from '../characterMeta'
import type { ImportSource } from '../characterMeta'
import { findChaIdHolders } from '../process/coldCharacterRestore'
import { isModuleStub } from '../storage/moduleStub'
import { getPageStorageMode } from '../storage/pageStorageMode'
import { isSavingStopped } from '../globalApi.svelte'
import { ASSET_FOLDER_KEY } from '../studio/assets/assetOwnerKeys'
import { moduleSlotsWithId } from '../studio/edit/assetSetters'
import { DBState } from '../stores.svelte'
import { ownerAssetNames, planFolderImport, readAssetGod } from './assetGod'
import type { FolderImportPlan } from './assetGod'
import { planMemoImport, readCmv5 } from './cmv5'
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
    if (source === 'pluginManager') {
        // Display names are not per owner: the Plugins page asks `pluginManagerOfferState`.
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

/** Not now: records `dismissed` for this source only. */
export function dismiss(source: ImportSource): 'written' | 'unchanged' | 'unreadable' {
    return setImportMarker(DBState.db, source, 'dismissed', Date.now())
}
