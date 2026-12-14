import { get } from 'svelte/store'
import { language } from '../../lang'
import { alertError, alertNormal, alertWait } from '../alert'
import { MEMO_MAX, importMarker, setImportMarker } from '../characterMeta'
import type { ImportSource } from '../characterMeta'
import { announceCharMetaUnreadable } from '../characterMetaNotice'
import { pageThumbDeps } from '../characterMetaThumb'
import { announcePluginMetaUnreadable } from '../plugins/pluginMeta'
import { saveAsset, isCharacterUnsavable, moduleCommitVerdict } from '../globalApi.svelte'
import { findChaIdHolders, readColdCharacterCopy } from '../process/coldCharacterRestore'
import { beginBusy } from '../process/memory/busyActions'
import { nominateForPutBack } from '../process/memory/characterPutBack'
import type { ModulePutBackOutcome } from '../process/memory/modulePutBack'
import { nominateModuleForPutBack } from '../process/memory/modulePutBack'
import { restoredBytesOf } from '../process/memory/restoredBytes'
import type { RisuModule } from '../process/modules'
import type { character } from '../storage/database.svelte'
import { isModuleStub } from '../storage/moduleStub'
import { markCharacterForSave } from '../storage/characterSaveMarks'
import { getPageStorageMode } from '../storage/pageStorageMode'
import { slotIsRecordedStub } from '../storage/store2/moduleStubMatch'
import { getResidency } from '../storage/store2/residencyActive'
import { DBState, frozenSaveKeysStore } from '../stores.svelte'
import { ASSET_FOLDER_KEY } from '../studio/assets/assetOwnerKeys'
import type { AssetFolderDoc } from '../studio/assets/folderCodec'
import { moduleSlotsWithId } from '../studio/edit/assetSetters'
import { buildWrittenModule } from '../studio/edit/studioSetters'
import type { UndoToastInit } from '../toast/toastHost.svelte'
import { ownerAssetNames, planFolderImport, readAssetGod } from './assetGod'
import type { AssetGodFolder, FolderImportPlan } from './assetGod'
import { applyMemoImport, importThumb, planMemoImport, readCmv5 } from './cmv5'
import type { Cmv5Read, ImportThumbDeps } from './cmv5'
import { saveAndWait, productionRunCommitDeps, waitRounds } from './commitWait'
import type { RunCommitDeps } from './commitWait'
import { fullOwnerForWrite, liveFullOwner } from './ownerAccess'
import { applyAliasImport, readPluginManagerAliases } from './pluginManager'
import type { LiveFullOwner, OwnerRef, SkipReason } from './ownerAccess'
import type { UndoRecord } from './undo'

/**
 * The library run of the plugin import: CMv5 memos and thumbnails, AssetGod thumbnails, then AssetGod folders, one owner at a
 * time. An owner is acquired, written in one synchronous stretch, confirmed committed, released and nominated for put-back
 * before the next one. Plugin data is only read; the app's own value always wins. Every wait ends on a save stop, on Cancel
 * or on a ceiling, and the run lock is released in a `finally`. A fault inside a phase ends the run like a stop: the final
 * notice still reports what landed and the fault is shown as an error.
 */

/** Restored bytes above this stop the run so the next one continues; a soft value. */
export const DEFAULT_BUDGET_BYTES = 64 * 1024 * 1024
/** Commits awaited for a nominated owner to go back to a stub. */
const PUT_BACK_ROUNDS = 3
/** Names listed per reason in the final notice before "and N more". */
const NAME_CAP = 10

export type SkipLabel =
    | SkipReason
    | 'restricted' | 'group' | 'not-found' | 'plugin-unreadable' | 'folder-unreadable' | 'name-refused'
    | 'asset-missing' | 'image-unusable' | 'cmv5-first' | 'could-not-be-read' | 'not-saved' | 'names-unreadable' | 'plugin-not-found'

export interface SkipEntry {
    reason: SkipLabel
    /** A transient skip may succeed on a later run and withholds that source's `done`. */
    transient: boolean
    source: ImportSource
    count: number
    name?: string
}

export type StopKind = 'save-unconfirmed' | 'module-blocked' | 'memory' | 'cancelled'

export interface RunReport {
    status: 'busy' | 'saving-off' | 'finished'
    stop: StopKind | null
    imported: { memos: number, thumbs: number, folders: number, aliases: number }
    kept: number
    shortened: number
    /** Display names cut to their cap; counted apart from `shortened`, which counts memos. */
    aliasesShortened: number
    foldersNotCreated: number
    skips: SkipEntry[]
    notReached: number
    modulesUnloaded: number
    modulesStayed: number
    charactersStayed: number
    /** Names of modules that stayed loaded because something else held them. */
    inUse: string[]
    done: ImportSource[]
    record: UndoRecord
}

export interface RunDeps {
    commit: RunCommitDeps
    /** The same-stretch lookup of the live full owner; a seam for tests. */
    liveFullOwner: (ref: OwnerRef) => LiveFullOwner | null
    thumb: ImportThumbDeps
    postUndo: (init: UndoToastInit) => unknown
}

export function productionRunDeps(): RunDeps {
    return {
        commit: productionRunCommitDeps(),
        liveFullOwner,
        thumb: { ...pageThumbDeps, save: (bytes) => saveAsset(bytes, '', 'thumb.jpg') },
        postUndo: async (init) => (await import('../toast/toastHost.svelte')).postUndoToast(init),
    }
}

// ---- the run lock

let activeRun: AbortController | null = null

/** Takes the single-flight lock; null when a run or an undo holds it. */
export function takeRunLock(): AbortController | null {
    if (activeRun !== null) {
        return null
    }
    activeRun = new AbortController()
    return activeRun
}

export function releaseRunLock(controller: AbortController): void {
    if (activeRun === controller) {
        activeRun = null
    }
}

export function pluginImportRunning(): boolean {
    return activeRun !== null
}

/** Ends the waits of the running import at once; what landed stays. */
export function cancelPluginImport(): void {
    activeRun?.abort()
}

// ---- one owner

export type FolderChange = { kind: 'set', doc: AssetFolderDoc } | { kind: 'remove' } | { kind: 'none' }
export type Built<T> = { skip: SkipLabel, transient: boolean } | { value: T, change: FolderChange }
export type PutBack = 'none' | 'unloaded' | 'stayed' | 'in-use'
export type PassStop = 'save-unconfirmed' | 'module-blocked' | 'cancelled'
export type PassResult<T> =
    | { kind: 'skip', reason: SkipLabel, transient: boolean, putBack: PutBack, loadedHere: boolean, stop: PassStop | null }
    | { kind: 'done', value: T, putBack: PutBack, loadedHere: boolean }
    | { kind: 'stop', stop: PassStop, value: T | null, putBack: PutBack, loadedHere: boolean }

interface Track {
    hold: { release(): void } | null
    loadedHere: boolean
}

type StretchFailure = { ok: false, skip: SkipLabel, transient: boolean } | { ok: false, cancelled: true }
type Stretch = { ok: true, live: LiveFullOwner, before: number } | StretchFailure

/**
 * Holds the owner and records the hold on `track`. Cancel during the load is the run's cancelled stop, not an error: the
 * load may still have brought the body in, so the owner counts as loaded here and is nominated for put-back.
 */
async function acquireHeld(ref: OwnerRef, signal: AbortSignal, track: Track): Promise<{ ok: true } | StretchFailure> {
    let acquired: Awaited<ReturnType<typeof fullOwnerForWrite>>
    try {
        acquired = await fullOwnerForWrite(ref, signal)
    } catch (error) {
        if (signal.aborted) {
            track.loadedHere ||= ref.kind === 'module'
            return { ok: false, cancelled: true }
        }
        throw error
    }
    if ('status' in acquired) {
        track.loadedHere ||= acquired.nominate
        return { ok: false, skip: acquired.reason, transient: acquired.transient }
    }
    track.hold = acquired
    track.loadedHere ||= acquired.loadedHere
    return { ok: true }
}

/** The write itself, synchronous: a character in place plus an explicit mark, a module as a replaced slot. */
function writeChange(live: LiveFullOwner, change: FolderChange): void {
    if (change.kind === 'none') {
        return
    }
    if (live.kind === 'character') {
        const holder = live.holder as character
        if (change.kind === 'set') {
            holder.extentions ??= {}
            holder.extentions[ASSET_FOLDER_KEY] = change.doc
        } else if (holder.extentions) {
            delete holder.extentions[ASSET_FOLDER_KEY]
        }
        markCharacterForSave(holder.chaId)
        return
    }
    DBState.db.modules[live.index] = buildWrittenModule(live.slot, [], {
        folder: change.kind === 'set' ? { kind: 'set', doc: change.doc } : { kind: 'remove' },
        retained: null,
    })
}

/** The folder document of a live full owner, as stored. */
export function storedFolderDoc(live: LiveFullOwner): unknown {
    return live.kind === 'character' ? (live.holder as character).extentions?.[ASSET_FOLDER_KEY] : live.slot[ASSET_FOLDER_KEY]
}

/** The owner as an object the asset-name reader accepts. */
export function liveOwnerObject(live: LiveFullOwner): object {
    return live.kind === 'character' ? live.holder : live.slot
}

type Judged = 'saved' | PassStop

function judgeCommit(ref: OwnerRef, waited: Awaited<ReturnType<typeof saveAndWait>>): Judged {
    if (waited === 'cancelled') {
        return 'cancelled'
    }
    if (waited !== 'covered') {
        return 'save-unconfirmed'
    }
    if (ref.kind === 'character') {
        const frozen = get(frozenSaveKeysStore).some((entry) => entry.chaId === ref.chaId)
        return isCharacterUnsavable(ref.chaId) || frozen ? 'save-unconfirmed' : 'saved'
    }
    const verdict = moduleCommitVerdict(ref.id)
    return verdict === 'saved' ? 'saved' : verdict === 'blocked' ? 'module-blocked' : 'save-unconfirmed'
}

function characterSettled(chaId: string): boolean {
    const holders = findChaIdHolders(chaId)
    return holders.length === 0 || (holders.length === 1 && Boolean(DBState.db.characters[holders[0]].coldstorage))
}

function moduleBack(outcome: ModulePutBackOutcome): PutBack {
    if (outcome === 'swapped' || outcome === 'not-loaded' || outcome === 'gone') {
        return 'unloaded'
    }
    return outcome === 'in-use' ? 'in-use' : 'stayed'
}

/**
 * Nominates a character or module this call loaded and waits a bounded number of commits for it to go back. With
 * `nominateOnly` (the save did not confirm or Cancel was pressed) it nominates and waits for nothing.
 */
async function settlePutBack(ref: OwnerRef, signal: AbortSignal, deps: RunDeps, nominateOnly: boolean): Promise<{ putBack: PutBack, exit: 'stopped' | 'cancelled' | null }> {
    if (ref.kind === 'character') {
        const answer = nominateForPutBack(ref.chaId)
        // Not loaded or gone is judged by what the list holds now: a stub (or no holder) is unloaded, a full body is not.
        if (answer === 'not-loaded' || answer === 'gone') {
            return { putBack: characterSettled(ref.chaId) ? 'unloaded' : 'stayed', exit: null }
        }
        if (answer !== 'nominated' || nominateOnly) {
            return { putBack: 'stayed', exit: null }
        }
        const waited = await waitRounds(deps.commit, PUT_BACK_ROUNDS, () => characterSettled(ref.chaId), signal)
        const exit = waited === 'stopped' || waited === 'cancelled' ? waited : null
        return { putBack: characterSettled(ref.chaId) ? 'unloaded' : 'stayed', exit }
    }
    let outcome: ModulePutBackOutcome | null = null
    const nominated = nominateModuleForPutBack(ref.id)
    void nominated.then((value) => { outcome = value })
    // A synchronous answer is an already settled promise and is read before the pending one.
    const first = await Promise.race([nominated, Promise.resolve(null)])
    if (first !== null) {
        return { putBack: moduleBack(first), exit: null }
    }
    if (nominateOnly) {
        return { putBack: 'stayed', exit: null }
    }
    const waited = await waitRounds(deps.commit, PUT_BACK_ROUNDS, () => outcome !== null, signal)
    const exit = waited === 'stopped' || waited === 'cancelled' ? waited : null
    return { putBack: outcome === null ? 'stayed' : moduleBack(outcome), exit }
}

/**
 * One owner, start to finish: busy entry, acquire, the same-stretch write, release, the commit wait and the verdict, then
 * the put-back nomination and its bounded wait. The busy entry and the hold are gone before any wait, or the put-back
 * defers and a module nomination answers `in-use`.
 */
export async function ownerPass<T>(ref: OwnerRef, signal: AbortSignal, deps: RunDeps, build: (live: LiveFullOwner) => Built<T>): Promise<PassResult<T>> {
    const track: Track = { hold: null, loadedHere: false }
    const busy = beginBusy('import')
    let stretch: Stretch = { ok: false, skip: 'could-not-be-loaded', transient: true }
    let built: Built<T> | null = null
    try {
        // A body the put-back swapped away while the acquire awaited releases the hold and acquires once more.
        for (let attempt = 0; attempt < 2; attempt++) {
            const acquisition = await acquireHeld(ref, signal, track)
            if (acquisition.ok === false) {
                stretch = acquisition
                break
            }
            // No await from here to the write: the mark count, the live owner, the build and the write are one stretch.
            const before = deps.commit.getMarkCount()
            const live = deps.liveFullOwner(ref)
            if (live !== null) {
                stretch = { ok: true, live, before }
                built = build(live)
                if (!('skip' in built)) {
                    writeChange(live, built.change)
                }
                break
            }
            track.hold?.release()
            track.hold = null
        }
    } finally {
        busy.end()
        track.hold?.release()
    }
    const loadedHere = track.loadedHere
    let judged: Judged | null = null
    if (stretch.ok && built !== null && !('skip' in built) && built.change.kind !== 'none') {
        judged = judgeCommit(ref, await saveAndWait(deps.commit, stretch.before, signal))
    }
    const cancelledLoad = !stretch.ok && 'cancelled' in stretch
    const nominateOnly = cancelledLoad || (judged !== null && judged !== 'saved')
    const settled = loadedHere ? await settlePutBack(ref, signal, deps, nominateOnly) : { putBack: 'none' as PutBack, exit: null }
    if (cancelledLoad) {
        return { kind: 'stop', stop: 'cancelled', value: null, putBack: settled.putBack, loadedHere }
    }
    const refusal: { skip: SkipLabel, transient: boolean } | null = !stretch.ok && 'skip' in stretch ? stretch : built !== null && 'skip' in built ? built : null
    const written: { value: T } | null = built !== null && !('skip' in built) ? { value: built.value } : null
    if (judged !== null && judged !== 'saved') {
        return { kind: 'stop', stop: judged, value: written === null ? null : written.value, putBack: settled.putBack, loadedHere }
    }
    const exitStop: PassStop | null = settled.exit === 'stopped' ? 'save-unconfirmed' : settled.exit === 'cancelled' ? 'cancelled' : null
    if (refusal !== null) {
        return { kind: 'skip', reason: refusal.skip, transient: refusal.transient, putBack: settled.putBack, loadedHere, stop: exitStop }
    }
    if (exitStop !== null) {
        return { kind: 'stop', stop: exitStop, value: written === null ? null : written.value, putBack: settled.putBack, loadedHere }
    }
    return { kind: 'done', value: (written as { value: T }).value, putBack: settled.putBack, loadedHere }
}

// ---- the report

function emptyRecord(): UndoRecord {
    return { memos: [], thumbs: [], done: [], folders: [], aliases: [] }
}

function emptyReport(status: RunReport['status']): RunReport {
    return {
        status, stop: null, imported: { memos: 0, thumbs: 0, folders: 0, aliases: 0 }, kept: 0, shortened: 0, aliasesShortened: 0, foldersNotCreated: 0, skips: [],
        notReached: 0, modulesUnloaded: 0, modulesStayed: 0, charactersStayed: 0, inUse: [], done: [], record: emptyRecord(),
    }
}

function reasonText(reason: SkipLabel): string {
    switch (reason) {
        case 'restricted': return language.pluginImportReasonRestricted
        case 'group': return language.pluginImportReasonGroup
        case 'shared-id': return language.pluginImportReasonSharedId
        case 'deleted': return language.pluginImportReasonDeleted
        case 'not-found': return language.pluginImportReasonNotFound
        case 'plugin-unreadable': return language.pluginImportReasonPluginUnreadable
        case 'folder-unreadable': return language.pluginImportReasonFolderUnreadable
        case 'name-refused': return language.pluginImportReasonNameRefused
        case 'asset-missing': return language.pluginImportReasonAssetMissing
        case 'image-unusable': return language.pluginImportReasonImageUnusable
        case 'changed-outside': return language.pluginImportReasonChangedOutside
        case 'cmv5-first': return language.pluginImportReasonCmv5First
        case 'could-not-be-read': return language.pluginImportReasonNotRead
        case 'could-not-be-loaded': return language.pluginImportReasonNotLoaded
        case 'not-saved': return language.pluginImportReasonNotSaved
        case 'names-unreadable': return language.pluginImportReasonNamesUnreadable
        case 'plugin-not-found': return language.pluginImportReasonPluginNotFound
    }
}

function namesText(names: readonly string[]): string {
    const shown = names.slice(0, NAME_CAP).join(', ')
    return names.length > NAME_CAP ? `${shown}, ${language.pluginImportMoreNames(names.length - NAME_CAP)}` : shown
}

/** The sentences for what landed: the library sentence for memos, thumbnails and folders, and its own sentence for display names. */
function importedLines(imported: RunReport['imported']): string[] {
    const { memos, thumbs, folders, aliases } = imported
    const lines: string[] = []
    if (memos + thumbs + folders > 0) {
        lines.push(language.pluginImportImported(memos, thumbs, folders))
    }
    if (aliases > 0) {
        lines.push(language.pluginImportImportedAliases(aliases))
    }
    return lines
}

/** The final notice: counts, skips per reason, names for the transient reasons, module put-back, the stop and the hint. */
export function describeRun(report: RunReport): string {
    const lines: string[] = []
    const { memos, thumbs, folders, aliases } = report.imported
    const libraryImported = memos + thumbs + folders > 0
    const imported = libraryImported || aliases > 0
    if (imported) {
        lines.push(...importedLines(report.imported))
    }
    if (report.kept > 0) {
        lines.push(language.pluginImportKept(report.kept))
    }
    if (report.shortened > 0) {
        lines.push(language.pluginImportShortened(report.shortened))
    }
    if (report.aliasesShortened > 0) {
        lines.push(language.pluginImportAliasesShortened(report.aliasesShortened))
    }
    if (report.foldersNotCreated > 0) {
        lines.push(language.pluginImportFoldersNotCreated(report.foldersNotCreated))
    }
    const counts = new Map<SkipLabel, number>()
    for (const skip of report.skips) {
        counts.set(skip.reason, (counts.get(skip.reason) ?? 0) + skip.count)
    }
    if (counts.size > 0) {
        // The unreadable display names are one fact about the whole value, not a count of items.
        lines.push(language.pluginImportSkipped([...counts].map(([reason, count]) => reason === 'names-unreadable' ? reasonText(reason) : `${reasonText(reason)} ${count}`).join(', ')))
    }
    const tryAgain = [...new Set(report.skips.filter((skip) => skip.transient && skip.name !== undefined).map((skip) => skip.name as string))]
    if (tryAgain.length > 0) {
        lines.push(language.pluginImportTryAgain(namesText(tryAgain)))
    }
    if (report.modulesUnloaded + report.modulesStayed > 0) {
        lines.push(language.pluginImportModules(report.modulesUnloaded, report.modulesStayed))
    }
    if (report.inUse.length > 0) {
        lines.push(language.pluginImportInUse(namesText(report.inUse)))
    }
    if (report.stop !== null) {
        lines.push(report.stop === 'cancelled' ? language.pluginImportCancelled
            : report.stop === 'save-unconfirmed' ? language.pluginImportSaveUnconfirmed
                : report.stop === 'module-blocked' ? language.pluginImportModuleBlocked
                    : language.pluginImportMemoryStop)
        if (report.notReached > 0) {
            lines.push(language.pluginImportNotReached(report.notReached))
        }
    }
    if (lines.length === 0) {
        lines.push(language.pluginImportNothing)
    }
    if (libraryImported) {
        lines.push(language.pluginImportTurnOff)
    }
    return lines.join('\n')
}

// ---- the run

interface Ctx {
    report: RunReport
    signal: AbortSignal
    deps: RunDeps
    budget: number
    cmv5: Cmv5Read | null
    metaAnnounced: boolean
}

function skip(ctx: Ctx, source: ImportSource, reason: SkipLabel, transient: boolean, name?: string, count = 1): void {
    if (count > 0) {
        ctx.report.skips.push({ reason, transient, source, count, name })
    }
}

function metaUnreadable(ctx: Ctx, source: ImportSource, count = 1): void {
    if (!ctx.metaAnnounced) {
        ctx.metaAnnounced = true
        announceCharMetaUnreadable()
    }
    skip(ctx, source, 'could-not-be-read', false, undefined, count)
}

function hasTransient(ctx: Ctx, source: ImportSource): boolean {
    return ctx.report.skips.some((entry) => entry.source === source && entry.transient)
}

function progress(done: number, total: number): void {
    alertWait(language.pluginImportProgress(done, total), cancelPluginImport)
}

/** Waits for the meta change to commit; a failure or Cancel is the run's stop. */
async function confirmMeta(ctx: Ctx, before: number): Promise<boolean> {
    const waited = await saveAndWait(ctx.deps.commit, before, ctx.signal)
    if (waited === 'covered') {
        return true
    }
    ctx.report.stop = waited === 'cancelled' ? 'cancelled' : 'save-unconfirmed'
    return false
}

/** Sets `done` for a source unless it is set already (a rerun changes nothing), then confirms it. */
async function markDone(ctx: Ctx, source: ImportSource): Promise<void> {
    if (importMarker(DBState.db, source)?.done !== undefined) {
        return
    }
    const before = ctx.deps.commit.getMarkCount()
    const at = Date.now()
    const result = setImportMarker(DBState.db, source, 'done', at)
    if (result === 'unreadable') {
        metaUnreadable(ctx, source)
        return
    }
    if (result === 'written') {
        ctx.report.record.done.push({ source, at })
        ctx.report.done.push(source)
        await confirmMeta(ctx, before)
    }
}

function thumbOf(map: Cmv5Read | null, chaId: string): string {
    if (map === null || 'error' in map || !(map.thumbs instanceof Map)) {
        return ''
    }
    return map.thumbs.get(chaId) ?? ''
}

/** Imports one thumbnail and records the path for Undo. Returns whether the thumbnail landed. */
async function thumbOne(ctx: Ctx, source: ImportSource, chaId: string, data: string, name?: string): Promise<void> {
    let saved = ''
    const deps: ImportThumbDeps = { ...ctx.deps.thumb, save: async (bytes) => { saved = await ctx.deps.thumb.save(bytes); return saved } }
    const result = await importThumb(() => DBState.db, chaId, data, deps, ctx.signal)
    switch (result) {
        case 'written':
            ctx.report.imported.thumbs++
            ctx.report.record.thumbs.push([chaId, saved])
            break
        case 'kept':
            ctx.report.kept++
            break
        case 'unusable':
            skip(ctx, source, 'image-unusable', false, name)
            break
        case 'failed':
            skip(ctx, source, 'not-saved', true, name ?? chaId)
            break
        case 'gone':
            skip(ctx, source, 'not-found', false, name)
            break
        case 'unreadable':
            metaUnreadable(ctx, source)
            break
    }
}

/**
 * The display names of plugin-manager, imported first: they need no owner and no wait beyond one confirmed commit. The read,
 * the mark count, the plan and the write are one synchronous stretch. Plugin data is only read. An empty read is not an
 * import and sets nothing; an unreadable plugin meta is a transient skip that withholds `done`.
 */
async function pluginManagerPhase(ctx: Ctx): Promise<void> {
    const read = readPluginManagerAliases(DBState.db.plugins)
    if (read.size === 0) {
        return
    }
    const before = ctx.deps.commit.getMarkCount()
    const applied = applyAliasImport(DBState.db, read)
    if (applied.status === 'unreadable' || applied.status === 'invalid') {
        announcePluginMetaUnreadable()
        skip(ctx, 'pluginManager', 'names-unreadable', true)
        return
    }
    ctx.report.kept += applied.kept
    skip(ctx, 'pluginManager', 'plugin-not-found', false, undefined, applied.gone)
    ctx.report.imported.aliases += applied.written.length
    ctx.report.aliasesShortened += applied.shortened
    ctx.report.record.aliases = [...(ctx.report.record.aliases ?? []), ...applied.written]
    if (applied.written.length > 0 && !(await confirmMeta(ctx, before))) {
        return
    }
    if (ctx.report.stop === null && !hasTransient(ctx, 'pluginManager')) {
        await markDone(ctx, 'pluginManager')
    }
}

async function cmv5Phase(ctx: Ctx): Promise<void> {
    const cm = await readCmv5()
    ctx.cmv5 = cm
    if ('error' in cm) {
        skip(ctx, 'cmv5', 'could-not-be-read', true, 'Character Manager')
        return
    }
    const memoBefore = ctx.deps.commit.getMarkCount()
    let memoWrote = false
    if (cm.memos === 'unreadable') {
        skip(ctx, 'cmv5', 'plugin-unreadable', false)
    } else if (cm.memos instanceof Map) {
        const plan = planMemoImport(DBState.db, cm.memos)
        if (plan.unreadable) {
            metaUnreadable(ctx, 'cmv5', cm.memos.size)
        } else {
            const texts = new Map(plan.write)
            const applied = applyMemoImport(DBState.db, plan)
            if (applied.status === 'unreadable') {
                metaUnreadable(ctx, 'cmv5', plan.write.length)
            } else {
                ctx.report.kept += plan.kept + applied.kept
                skip(ctx, 'cmv5', 'not-found', false, undefined, plan.gone + applied.gone)
                ctx.report.imported.memos += applied.written.length
                ctx.report.shortened += applied.written.filter(([chaId]) => (texts.get(chaId)?.length ?? 0) > MEMO_MAX).length
                ctx.report.record.memos.push(...applied.written)
                memoWrote = applied.written.length > 0
            }
        }
    }
    if (ctx.signal.aborted) {
        ctx.report.stop = 'cancelled'
        return
    }
    if (memoWrote && !(await confirmMeta(ctx, memoBefore))) {
        return
    }
    const thumbBefore = ctx.deps.commit.getMarkCount()
    if (cm.thumbs === 'unreadable') {
        skip(ctx, 'cmv5', 'plugin-unreadable', false)
    } else if (cm.thumbs instanceof Map) {
        const entries = [...cm.thumbs].filter(([, data]) => data !== '')
        for (let at = 0; at < entries.length; at++) {
            if (ctx.signal.aborted) {
                ctx.report.stop = 'cancelled'
                ctx.report.notReached += entries.length - at
                break
            }
            progress(at + 1, entries.length)
            await thumbOne(ctx, 'cmv5', entries[at][0], entries[at][1])
        }
    }
    if (ctx.report.stop === null && ctx.report.record.thumbs.length > 0 && !(await confirmMeta(ctx, thumbBefore))) {
        return
    }
    if (ctx.report.stop === null && !hasTransient(ctx, 'cmv5')) {
        await markDone(ctx, 'cmv5')
    }
}

interface FolderTarget {
    ref: OwnerRef
    name: string
    folders: AssetGodFolder[]
}

function countPlan(ctx: Ctx, plan: FolderImportPlan, name: string): void {
    ctx.report.imported.folders += plan.created.length + plan.filled.length
    ctx.report.kept += plan.keptNames + plan.keptFolders
    ctx.report.foldersNotCreated += plan.notCreated.length
    for (const refused of plan.refusedNames) {
        skip(ctx, 'assetGod', 'name-refused', false, refused)
    }
    skip(ctx, 'assetGod', 'asset-missing', false, name, plan.missing)
}

/** Reads one owner's AssetGod data and plans its folders; an owner with ops becomes a write target. */
function scanOwner(ctx: Ctx, source: object, ref: OwnerRef, name: string, stored: unknown, targets: FolderTarget[]): void {
    const read = readAssetGod(source)
    if (read === 'absent') {
        return
    }
    if (read === 'unreadable') {
        skip(ctx, 'assetGod', 'plugin-unreadable', false, name)
        return
    }
    const plan = planFolderImport(stored, ownerAssetNames(source), read.folders)
    if (plan.unreadable) {
        skip(ctx, 'assetGod', 'folder-unreadable', false, name)
    } else if (plan.ops.length > 0) {
        targets.push({ ref, name, folders: read.folders })
    } else {
        countPlan(ctx, plan, name)
    }
}

async function scanCharacter(ctx: Ctx, slot: character, seen: Set<string>, targets: FolderTarget[]): Promise<void> {
    const chaId = typeof slot.chaId === 'string' ? slot.chaId : ''
    if (chaId === '' || seen.has(chaId)) {
        return
    }
    seen.add(chaId)
    if (findChaIdHolders(chaId).length > 1) {
        skip(ctx, 'assetGod', 'shared-id', false, slot.name)
        return
    }
    let source: character = slot
    if (slot.coldstorage) {
        const copy = await readColdCharacterCopy(slot)
        if (copy.status !== 'ok') {
            skip(ctx, 'assetGod', 'could-not-be-read', true, slot.name)
            return
        }
        if (copy.character.type === 'group') {
            return
        }
        source = copy.character as character
    }
    const read = readAssetGod(source)
    if (read === 'absent') {
        return
    }
    if (read === 'unreadable') {
        skip(ctx, 'assetGod', 'plugin-unreadable', false, source.name)
        return
    }
    if (source.license === 'private') {
        skip(ctx, 'assetGod', 'restricted', false, source.name)
        return
    }
    if (read.thumbnail === 'unusable') {
        skip(ctx, 'assetGod', 'image-unusable', false, source.name)
    } else if (read.thumbnail !== null) {
        if (ctx.cmv5 === null || 'error' in ctx.cmv5) {
            // CMv5's thumbnail comes first and cannot be looked up.
            skip(ctx, 'assetGod', 'could-not-be-read', true, source.name)
        } else if (thumbOf(ctx.cmv5, chaId) !== '') {
            skip(ctx, 'assetGod', 'cmv5-first', false, source.name)
        } else {
            await thumbOne(ctx, 'assetGod', chaId, read.thumbnail, source.name)
        }
    }
    scanOwner(ctx, source, { kind: 'character', chaId }, source.name, source.extentions?.[ASSET_FOLDER_KEY], targets)
}

async function scanModule(ctx: Ctx, slot: RisuModule, seen: Set<string>, targets: FolderTarget[]): Promise<void> {
    const id = typeof slot.id === 'string' ? slot.id : ''
    if (id === '' || seen.has(id)) {
        return
    }
    seen.add(id)
    if (moduleSlotsWithId(DBState.db.modules, id).length > 1) {
        skip(ctx, 'assetGod', 'shared-id', false, slot.name)
        return
    }
    let source: RisuModule = slot
    if (isModuleStub(slot)) {
        const residency = getResidency()
        const handle = `${id}#0`
        const entry = residency === null ? null : residency.moduleEntryOf(handle)
        let recorded = false
        try {
            recorded = entry !== null && slotIsRecordedStub(slot, entry)
        } catch {
            recorded = false
        }
        if (residency === null || entry === null) {
            skip(ctx, 'assetGod', 'could-not-be-read', true, slot.name)
            return
        }
        if (!recorded) {
            skip(ctx, 'assetGod', 'changed-outside', false, slot.name)
            return
        }
        const read = await residency.readModule(handle)
        if (read.status === 'error') {
            skip(ctx, 'assetGod', 'could-not-be-read', true, slot.name)
            return
        }
        source = read.value as unknown as RisuModule
    }
    scanOwner(ctx, source, { kind: 'module', id }, source.name ?? slot.name, source[ASSET_FOLDER_KEY], targets)
}

function budgetExceeded(restored: ReadonlySet<string>, budget: number): boolean {
    let total = 0
    for (const chaId of restored) {
        total += restoredBytesOf(chaId)
    }
    return total > budget
}

function recordPutBack(ctx: Ctx, ref: OwnerRef, putBack: PutBack, name: string): void {
    if (ref.kind === 'module') {
        if (putBack === 'unloaded') {
            ctx.report.modulesUnloaded++
        } else if (putBack === 'stayed' || putBack === 'in-use') {
            ctx.report.modulesStayed++
            if (putBack === 'in-use') {
                ctx.report.inUse.push(name)
            }
        }
    } else if (putBack === 'stayed' || putBack === 'in-use') {
        ctx.report.charactersStayed++
    }
}

async function folderPhase(ctx: Ctx, targets: FolderTarget[]): Promise<void> {
    const restored = new Set<string>()
    for (let at = 0; at < targets.length; at++) {
        const target = targets[at]
        if (ctx.signal.aborted) {
            ctx.report.stop = 'cancelled'
            ctx.report.notReached += targets.length - at
            return
        }
        if (budgetExceeded(restored, ctx.budget)) {
            ctx.report.stop = 'memory'
            ctx.report.notReached += targets.length - at
            return
        }
        progress(at + 1, targets.length)
        const result = await ownerPass<FolderImportPlan>(target.ref, ctx.signal, ctx.deps, (live) => {
            const plan = planFolderImport(storedFolderDoc(live), ownerAssetNames(liveOwnerObject(live)), target.folders)
            if (plan.unreadable) {
                return { skip: 'folder-unreadable', transient: false }
            }
            if (plan.ops.length === 0) {
                return { value: plan, change: { kind: 'none' } }
            }
            return { value: plan, change: plan.doc === null ? { kind: 'remove' } : { kind: 'set', doc: plan.doc } }
        })
        if (target.ref.kind === 'character' && result.loadedHere) {
            restored.add(target.ref.chaId)
        }
        recordPutBack(ctx, target.ref, result.putBack, target.name)
        if (result.kind === 'skip') {
            skip(ctx, 'assetGod', result.reason, result.transient, target.name)
        } else if (result.value !== null) {
            countPlan(ctx, result.value, target.name)
            if (result.value.ops.length > 0) {
                ctx.report.record.folders.push({ ref: target.ref, name: target.name, ops: result.value.ops })
            }
        }
        const stop = result.kind === 'stop' ? result.stop : result.kind === 'skip' ? result.stop : null
        if (stop !== null) {
            ctx.report.stop = stop
            // A cancel that arrived before anything landed leaves this owner untouched too, so it counts as not reached.
            const untouched = result.kind === 'stop' && stop === 'cancelled' && result.value === null
            ctx.report.notReached += targets.length - at - (untouched ? 0 : 1)
            return
        }
    }
}

async function assetGodPhase(ctx: Ctx): Promise<void> {
    const targets: FolderTarget[] = []
    const characters = [...DBState.db.characters]
    const modules = [...DBState.db.modules]
    const total = characters.length + modules.length
    const seenCharacters = new Set<string>()
    const seenModules = new Set<string>()
    const thumbsBefore = ctx.deps.commit.getMarkCount()
    const thumbsWritten = ctx.report.record.thumbs.length
    let done = 0
    for (const slot of characters) {
        if (ctx.signal.aborted) {
            ctx.report.stop = 'cancelled'
            return
        }
        progress(++done, total)
        if (slot.type === 'group') {
            if (readAssetGod(slot) !== 'absent') {
                skip(ctx, 'assetGod', 'group', false, slot.name)
            }
            continue
        }
        await scanCharacter(ctx, slot, seenCharacters, targets)
    }
    for (const slot of modules) {
        if (ctx.signal.aborted) {
            ctx.report.stop = 'cancelled'
            return
        }
        progress(++done, total)
        await scanModule(ctx, slot, seenModules, targets)
    }
    if (ctx.report.record.thumbs.length > thumbsWritten && !(await confirmMeta(ctx, thumbsBefore))) {
        return
    }
    await folderPhase(ctx, targets)
    if (ctx.report.stop === null && !hasTransient(ctx, 'assetGod')) {
        await markDone(ctx, 'assetGod')
    }
}

async function finish(report: RunReport, deps: RunDeps): Promise<void> {
    alertNormal(describeRun(report))
    const { memos, thumbs, folders, aliases } = report.imported
    if (memos + thumbs + folders + aliases > 0) {
        const { undoAction } = await import('./undo')
        await deps.postUndo({
            text: importedLines(report.imported).join(' '),
            actionLabel: language.uiCommon.undo,
            action: undoAction(report.record, deps),
        })
    }
}

/**
 * The whole library run. A held lock returns `busy` and does nothing; a page that cannot save shows one notice and reads
 * nothing. Everything else, a fault included, ends in the final notice, with what landed kept.
 */
export async function runPluginImport(opts?: { budgetBytes?: number, deps?: RunDeps }): Promise<RunReport> {
    if (pluginImportRunning()) {
        return emptyReport('busy')
    }
    const deps = opts?.deps ?? productionRunDeps()
    if (getPageStorageMode().kind !== 'store2' || deps.commit.isStopped()) {
        alertNormal(language.pluginImportSavingOff)
        return emptyReport('saving-off')
    }
    const controller = takeRunLock() as AbortController
    const report = emptyReport('finished')
    const ctx: Ctx = { report, signal: controller.signal, deps, budget: opts?.budgetBytes ?? DEFAULT_BUDGET_BYTES, cmv5: null, metaAnnounced: false }
    let fault: { error: unknown } | null = null
    try {
        alertWait(language.pluginImportScanning, cancelPluginImport)
        await pluginManagerPhase(ctx)
        if (report.stop === null) {
            await cmv5Phase(ctx)
        }
        if (report.stop === null) {
            await assetGodPhase(ctx)
        }
    } catch (error) {
        fault = { error }
    } finally {
        releaseRunLock(controller)
    }
    await finish(report, deps)
    if (fault !== null) {
        alertError(fault.error instanceof Error ? fault.error : String(fault.error))
    }
    return report
}
