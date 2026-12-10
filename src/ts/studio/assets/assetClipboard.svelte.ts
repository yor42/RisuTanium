// The Studio asset clipboard (MC-9969.2, MC-9969.20): Copy or Cut in the list of the open owner, Paste into the owner
// that is open later, and "Finish move" in the source. Page memory only; nothing here is persisted. A cross-owner Move
// never removes a source row unless the target provably holds it in a committed save: Cut removes nothing, Paste
// is one history step on the open target, and Finish re-verifies the target against a commit before it removes.
import { tick } from 'svelte'
import { get } from 'svelte/store'
import { DBState, frozenSaveKeysStore } from '../../stores.svelte'
import { parseStoredOwnerKey, type OwnerKey } from '../history/ownerPhase'
import type { HistoryClock } from '../history/historyModel'
import type { OwnerHistoryService, StudioResult } from '../history/ownerHistory.svelte'
import { clashingNames, resolveClashes, type ClashChoice, type PlannedFile } from './assetZip'
import { assetPoolKey } from './folderCodec'

export type AssetRowTuple = readonly string[]

// One picked row as a detached snapshot: the stored tuple (name, stored path, kind, ...) and the folder it was in.
export interface ClipboardRow {
    readonly tuple: AssetRowTuple
    readonly folder: string | null
}

export interface AssetClipboard {
    readonly owner: OwnerKey
    readonly label: string
    readonly cut: boolean
    readonly rows: readonly ClipboardRow[]
}

// A Cut that was pasted: what Finish may remove from the source once the paste is committed.
export interface PendingMove {
    readonly id: number
    readonly source: OwnerKey
    readonly sourceLabel: string
    readonly target: OwnerKey
    readonly targetLabel: string
    // The rows the paste actually landed, by the name and path they have in the SOURCE (a Rename in the target does not
    // change them); rows the clash choice left out stay in the source untouched.
    readonly rows: readonly { readonly name: string, readonly path: string }[]
    // True once the save loop committed the paste's mark; Finish is offered only then.
    readonly committed: boolean
}

let clipboard = $state.raw<AssetClipboard | null>(null)
let pendingMove = $state.raw<PendingMove | null>(null)
let moveCounter = 0

export function getAssetClipboard(): AssetClipboard | null {
    return clipboard
}

export function getPendingMove(): PendingMove | null {
    return pendingMove
}

export function clearPendingMove(): void {
    pendingMove = null
}

export function resetAssetClipboardForTests(): void {
    clipboard = null
    pendingMove = null
    moveCounter = 0
}

export type CopyRefusal = 'restricted' | 'copyOnly' | 'empty'

/**
 * Puts a detached snapshot of the picked rows into the clipboard. A restricted (private-licence) owner is refused: no
 * surface copies its content out. A module owner offers Copy only.
 */
export function copyToClipboard(
    service: Pick<OwnerHistoryService, 'view'>,
    input: { owner: OwnerKey, label: string, cut: boolean, rows: readonly { tuple: AssetRowTuple, folder: string | null }[] },
): { ok: true } | { ok: false, reason: CopyRefusal } {
    if (input.rows.length === 0) {
        return { ok: false, reason: 'empty' }
    }
    if (service.view(input.owner).restricted) {
        return { ok: false, reason: 'restricted' }
    }
    if (input.cut && parseStoredOwnerKey(input.owner)?.kind !== 'character') {
        return { ok: false, reason: 'copyOnly' }
    }
    clipboard = {
        owner: input.owner,
        label: input.label,
        cut: input.cut,
        rows: input.rows.map((row) => ({ tuple: [...row.tuple], folder: row.folder })),
    }
    return { ok: true }
}

export function clearAssetClipboard(): void {
    clipboard = null
}

// ---------------------------------------------------------------- the save loop, as the clipboard sees it

export interface CommitDeps {
    getMarkCount(): number
    getCommittedMarkCount(): number
    afterNextCommit(callback: () => void): void
    requestSaveNow(): void
    isStopped(): boolean
    // Calls back whenever saving stops; the returned function unsubscribes.
    onStopped(callback: () => void): () => void
}

// Calls back with the commit that covers `mark`; a stopped save loop ends the wait.
function watchCommit(deps: CommitDeps, mark: number, covered: () => void): void {
    const onCommit = (): void => {
        if (deps.getCommittedMarkCount() >= mark) {
            covered()
            return
        }
        if (!deps.isStopped()) {
            deps.afterNextCommit(onCommit)
        }
    }
    deps.afterNextCommit(onCommit)
}

// ---------------------------------------------------------------- paste

export interface PasteArgs {
    // The open owner, the target of the paste.
    target: OwnerKey
    targetLabel: string
    service: Pick<OwnerHistoryService, 'assetInsertPlaced' | 'view'>
    // The rows the target list holds now; read again after the clash answer.
    existingRows(): readonly { index: number, name: string }[]
    // One answer for every name that clashes; 'cancel' writes nothing.
    askClash(count: number): Promise<ClashChoice | 'cancel'>
    commit: CommitDeps
}

export type PasteOutcome =
    | { ok: true, pasted: number, skipped: number }
    | { ok: false, reason: 'empty' | 'same-owner' | 'restricted' | 'cancelled' | 'refused', result?: StudioResult }

// A planned file for the shared clash rule. `entry.offset` carries the clipboard row index back; no archive is read.
function plannedOf(row: ClipboardRow, at: number): PlannedFile {
    const name = row.tuple[0] ?? ''
    return {
        entry: { name, method: 0, flags: 0, crc: 0, compressedSize: 0, uncompressedSize: 0, offset: at, unreadable: null },
        name,
        folder: row.folder,
    }
}

/**
 * Pastes the clipboard into the open target as one history step: the rows, their folders and the file swap of a
 * Replace. A Copy keeps the clipboard; a Cut starts a pending move that Finish completes. Name clashes take the
 * duplicate choice of the ZIP import. A restricted target is refused and the clipboard stays.
 */
export async function pasteClipboard(args: PasteArgs): Promise<PasteOutcome> {
    const clip = clipboard
    if (clip === null || clip.rows.length === 0) {
        return { ok: false, reason: 'empty' }
    }
    if (clip.owner === args.target) {
        return { ok: false, reason: 'same-owner' }
    }
    if (args.service.view(args.target).restricted) {
        return { ok: false, reason: 'restricted' }
    }
    const files = clip.rows.map(plannedOf)
    let choice: ClashChoice = 'skip'
    const clashes = clashingNames(files, args.existingRows()).length
    if (clashes > 0) {
        const answer = await args.askClash(clashes)
        if (answer === 'cancel' || clipboard !== clip) {
            return { ok: false, reason: 'cancelled' }
        }
        choice = answer
    }
    // Read again after the answer: the list may have changed while the question was open.
    const existing = args.existingRows()
    const resolution = resolveClashes(files, existing, choice)
    const rowOf = (file: PlannedFile): ClipboardRow => clip.rows[file.entry.offset]
    const inserts = resolution.inserts.map((file) => {
        const source = rowOf(file)
        const tuple = [...source.tuple]
        tuple[0] = file.name
        return { tuple, folder: file.folder, sourceName: source.tuple[0] ?? '' }
    })
    const replaced = resolution.replaces.map((item) => {
        const row = rowOf(item.file)
        const held = existing.find((candidate) => candidate.index === item.existingIndex)
        return { index: item.existingIndex, name: held?.name ?? item.file.name, sourceName: row.tuple[0] ?? '', path: row.tuple[1] ?? '', ext: row.tuple[2] ?? '' }
    })
    const groups = new Map<string, { folder: string, names: string[] }>()
    for (const item of inserts) {
        if (item.folder === null) {
            continue
        }
        const key = assetPoolKey(item.folder)
        const group = groups.get(key)
        if (group) {
            group.names.push(item.tuple[0] ?? '')
        } else {
            groups.set(key, { folder: item.folder, names: [item.tuple[0] ?? ''] })
        }
    }
    const array = parseStoredOwnerKey(args.target)?.kind === 'module' ? 'assets' : 'additionalAssets'
    const landed = inserts.length + replaced.length
    if (landed === 0) {
        return { ok: true, pasted: 0, skipped: resolution.skipped.length }
    }
    const before = args.commit.getMarkCount()
    const result = args.service.assetInsertPlaced(
        args.target,
        array,
        inserts.map((item) => item.tuple),
        [...groups.values()],
        replaced.map((item) => ({ index: item.index, name: item.name, path: item.path, ext: item.ext })),
    )
    if (result.ok === false) {
        return { ok: false, reason: result.reason === 'restricted' ? 'restricted' : 'refused', result }
    }
    if (clip.cut) {
        const move: PendingMove = {
            id: ++moveCounter,
            source: clip.owner,
            sourceLabel: clip.label,
            target: args.target,
            targetLabel: args.targetLabel,
            rows: [...inserts.map((item) => ({ name: item.sourceName, path: item.tuple[1] ?? '' })), ...replaced.map((item) => ({ name: item.sourceName, path: item.path }))],
            committed: false,
        }
        pendingMove = move
        clipboard = null
        // A module write is marked by a reactive effect after the write, so the paste's own mark may not exist yet:
        // let it flush, then ask for a save. The request is a mark counted after the paste's, and the commit that
        // covers it covers the paste. Finish checks the target again at its own commit, whatever this offer showed.
        await tick()
        args.commit.requestSaveNow()
        const mark = args.commit.getMarkCount()
        // A request that raised no mark can never be committed: the offer stays hidden.
        if (mark > before) {
            watchCommit(args.commit, mark, () => {
                if (pendingMove?.id === move.id) {
                    pendingMove = { ...move, committed: true }
                }
            })
        }
    }
    return { ok: true, pasted: landed, skipped: resolution.skipped.length }
}

// ---------------------------------------------------------------- finish

export type TargetLookup =
    | { kind: 'none' | 'many' | 'stub' }
    | { kind: 'found', rows: readonly AssetRowTuple[] }

export interface FinishDeps extends CommitDeps {
    clock: Pick<HistoryClock, 'setTimeout' | 'clearTimeout'>
    ceilingMs: number
    // The target by its key, read now: a character by its holders, a module by id.
    findTarget(owner: OwnerKey): TargetLookup
    // The Studio save-ack rule: a character is neither unsavable nor frozen; a module's latest commit verdict is `saved`.
    isTargetSaved(owner: OwnerKey): boolean
    // The source's additional-asset rows now; null when the source cannot be read.
    readSource(owner: OwnerKey): readonly AssetRowTuple[] | null
    service(): Pick<OwnerHistoryService, 'assetDelete'> | null
}

export type FinishNotice = 'gone' | 'many' | 'open' | 'notSaved' | 'refused'

export type FinishOutcome =
    | { ok: true, removed: number, changedInSource: number, missingInTarget: number }
    | { ok: false, notice: FinishNotice, result?: StudioResult }

/**
 * Removes the moved rows from the source, after the paste is provably in a committed save of the target (steps 1 to 5
 * of the plan). Nothing is removed unless the commit that covers a fresh save request has run, the target is saved by
 * the Studio save-ack rules and no mark has arrived since that commit's snapshot; the checks and the one delete share
 * one synchronous stretch.
 */
export function finishMove(move: PendingMove, deps: FinishDeps): Promise<FinishOutcome> {
    const refusalOf = (lookup: TargetLookup): FinishOutcome | null => {
        switch (lookup.kind) {
            case 'none': return { ok: false, notice: 'gone' }
            case 'many': return { ok: false, notice: 'many' }
            case 'stub': return { ok: false, notice: 'open' }
            case 'found': return null
        }
    }
    const first = refusalOf(deps.findTarget(move.target))
    if (first !== null) {
        return Promise.resolve(first)
    }
    // The count is read before the request: a request that raised no mark, or a stopped loop, will never commit.
    const before = deps.getMarkCount()
    deps.requestSaveNow()
    const mark = deps.getMarkCount()
    if (mark <= before || deps.isStopped()) {
        return Promise.resolve({ ok: false, notice: 'notSaved' })
    }
    return new Promise<FinishOutcome>((resolve) => {
        let done = false
        let timer: unknown = null
        let unsubscribe: (() => void) | null = null
        const end = (outcome: FinishOutcome): void => {
            if (done) {
                return
            }
            done = true
            if (timer !== null) {
                deps.clock.clearTimeout(timer)
            }
            unsubscribe?.()
            resolve(outcome)
        }
        const onCommit = (): void => {
            if (done) {
                return
            }
            if (deps.getCommittedMarkCount() < mark) {
                deps.afterNextCommit(onCommit)
                return
            }
            // One synchronous stretch from here to the delete: no await.
            const lookup = deps.findTarget(move.target)
            const refused = refusalOf(lookup)
            if (refused !== null) {
                end(refused)
                return
            }
            if (!deps.isTargetSaved(move.target) || deps.getMarkCount() !== deps.getCommittedMarkCount()) {
                deps.afterNextCommit(onCommit)
                return
            }
            end(removeVerified(move, deps, (lookup as { kind: 'found', rows: readonly AssetRowTuple[] }).rows))
        }
        timer = deps.clock.setTimeout(() => end({ ok: false, notice: 'notSaved' }), deps.ceilingMs)
        unsubscribe = deps.onStopped(() => end({ ok: false, notice: 'notSaved' }))
        if (!done) {
            deps.afterNextCommit(onCommit)
        }
    })
}

// Steps 4 and 5: per snapshot row, removed only when the source row still equals the snapshot and the target holds the
// same stored path; then one `assetDelete` step on the source.
function removeVerified(move: PendingMove, deps: FinishDeps, targetRows: readonly AssetRowTuple[]): FinishOutcome {
    const sourceRows = deps.readSource(move.source)
    const service = deps.service()
    if (sourceRows === null || service === null) {
        return { ok: false, notice: 'refused' }
    }
    const targetPaths = new Set(targetRows.map((row) => row[1]))
    const taken = new Set<number>()
    const indexes: number[] = []
    let changedInSource = 0
    let missingInTarget = 0
    for (const row of move.rows) {
        const at = sourceRows.findIndex((candidate, index) => !taken.has(index) && candidate[0] === row.name && candidate[1] === row.path)
        if (at < 0) {
            changedInSource += 1
        } else if (!targetPaths.has(row.path)) {
            missingInTarget += 1
        } else {
            taken.add(at)
            indexes.push(at)
        }
    }
    if (indexes.length > 0) {
        const result = service.assetDelete(move.source, 'additionalAssets', indexes)
        if (result.ok === false) {
            return { ok: false, notice: 'refused', result }
        }
    }
    return { ok: true, removed: indexes.length, changedInSource, missingInTarget }
}

// ---------------------------------------------------------------- production wiring

// The save loop as the clipboard reads it, plus the two verdicts the Studio save-ack rules judge a target by.
export interface LoopDeps extends CommitDeps {
    isCharacterUnsavable(chaId: string): boolean
    moduleCommitVerdict(moduleId: string): 'saved' | 'unsavable' | 'blocked'
}

// Loaded on first use: the store layer's graph is not pulled in by importing the clipboard.
export async function productionLoopDeps(): Promise<LoopDeps> {
    const api = await import('../../globalApi.svelte')
    return {
        getMarkCount: api.getSaveMarkCount,
        getCommittedMarkCount: api.getCommittedSaveMarkCount,
        afterNextCommit: api.afterNextSaveCommit,
        requestSaveNow: api.requestSaveNow,
        isStopped: api.isSavingStopped,
        onStopped: api.onSavingStopped,
        isCharacterUnsavable: api.isCharacterUnsavable,
        moduleCommitVerdict: api.moduleCommitVerdict,
    }
}

export async function productionFinishDeps(loop: LoopDeps, service: () => Pick<OwnerHistoryService, 'assetDelete'> | null): Promise<FinishDeps> {
    const [cold, stubs, ack] = await Promise.all([import('../../process/coldRetained'), import('../../storage/moduleStub'), import('../edit/saveAck.svelte')])
    const characterOf = (chaId: string): TargetLookup => {
        const holders = cold.findChaIdHolders(chaId)
        if (holders.length === 0) {
            return { kind: 'none' }
        }
        if (holders.length > 1) {
            return { kind: 'many' }
        }
        const found = DBState.db.characters[holders[0]]
        if (found.type === 'group') {
            return { kind: 'none' }
        }
        return found.coldstorage ? { kind: 'stub' } : { kind: 'found', rows: found.additionalAssets ?? [] }
    }
    const moduleOf = (id: string): TargetLookup => {
        const slots = (DBState.db.modules ?? []).filter((module) => typeof module === 'object' && module !== null && (module as { id?: unknown }).id === id)
        if (slots.length === 0) {
            return { kind: 'none' }
        }
        if (slots.length > 1) {
            return { kind: 'many' }
        }
        const found = slots[0] as { assets?: AssetRowTuple[] }
        return stubs.isModuleStub(found) ? { kind: 'stub' } : { kind: 'found', rows: found.assets ?? [] }
    }
    return {
        ...loop,
        clock: { setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms), clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>) },
        ceilingMs: ack.ACK_CEILING_MS,
        findTarget(owner) {
            const parsed = parseStoredOwnerKey(owner)
            if (parsed === null || parsed.kind === 'chat') {
                return { kind: 'none' }
            }
            return parsed.kind === 'module' ? moduleOf(parsed.moduleId) : characterOf(parsed.chaId)
        },
        isTargetSaved(owner) {
            const parsed = parseStoredOwnerKey(owner)
            if (parsed === null || parsed.kind === 'chat') {
                return false
            }
            if (parsed.kind === 'module') {
                return loop.moduleCommitVerdict(parsed.moduleId) === 'saved'
            }
            return !loop.isCharacterUnsavable(parsed.chaId) && !get(frozenSaveKeysStore).some((entry) => entry.chaId === parsed.chaId)
        },
        readSource(owner) {
            const parsed = parseStoredOwnerKey(owner)
            if (parsed === null || parsed.kind !== 'character') {
                return null
            }
            const lookup = characterOf(parsed.chaId)
            return lookup.kind === 'found' ? lookup.rows : null
        },
        service,
    }
}