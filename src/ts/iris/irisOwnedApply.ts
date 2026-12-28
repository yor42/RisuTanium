/**
 * The Apply of an owned suggestion card (the settings, one persona, one module or one preset).
 *
 * The settings and persona cards write app data directly: the conversation outcome is decided first, and the data is written
 * only when that decision was stored, so a refused outcome write (a read-only record, a peer's change) writes nothing and a
 * decided card cannot be applied again. Module and preset cards write through Studio History, whose writes can be refused, so
 * they write first (each field one step, rolled back as a whole when a write is refused) and the outcome is read back and decided
 * after. Everything after the loads runs in one synchronous block, so nothing interleaves between the checks, the decision and
 * the writes. An apply that nobody watches runs that block inside one save.
 *
 * An applied settings, persona or preset card stores the values it replaced on itself, when they fit. `undoOwnedCard` writes
 * them back, only while every value is still the applied one, and never writes the conversation. Loaded only by dynamic import.
 */
import type { JsonValue } from '../storage/blockFrame'
import type { Database } from '../storage/database.svelte'
import { sameJsonValue, toPlainJson } from '../storage/store2/codec/normalize'
import { DBState } from '../stores.svelte'
import { IRIS_PERSONA_TOOL, IRIS_SETTINGS_TOOL, type DecidedIrisItem, type IrisDecision } from '../process/utility/conversations/irisCards'
import type { LiveReader } from '../studio/history/historyModel'
import type { OwnerHistoryService, StudioResult } from '../studio/history/ownerHistory.svelte'
import type { OwnerKey } from '../studio/history/ownerPhase'
import type { IrisApplyOutcome } from './irisApply'
import type { HybridApplyResult } from './irisCardApply'
import {
    IRIS_PERSONA_ARGS, IRIS_PRESET_FIELDS,
    type IrisOwnedChange, type IrisOwnedProposal, type IrisPersonaArg, type IrisPresetArg, type IrisScalarSettingKey,
} from './irisOwnedKind'
import { personaRefused, personaStale } from './irisPersonaProposal'
import { moduleRefusal, settingsRefused, settingsStale } from './irisSettingsProposal'
import { notKept, readUndo, undoFingerprint, undoRecordOf, undoUpperBound, type IrisUndoChange, type IrisUndoRecord } from './irisUndoRecord'
import type { IrisUndoState } from './irisUndoState'

/** The write operations an owned Apply needs, loaded on use so the module list operations and the persona list stay out of this module's own load. */
export interface OwnedOps {
    setModuleGlobal: (id: string, on: boolean) => void
    editPersona: (db: Database, id: string, field: 'name' | 'personaPrompt' | 'note', value: string) => boolean
    /** Shows written settings that the page holds outside the database (text colors and font, interface sizes, animation speed). */
    refreshLook: (paths: readonly IrisScalarSettingKey[]) => void
}

const COLOR_PATHS: readonly IrisScalarSettingKey[] = ['textTheme', 'font']
const SIZE_PATHS: readonly IrisScalarSettingKey[] = ['textAreaSize', 'textAreaTextSize', 'sideBarSize']

export async function loadOwnedOps(): Promise<OwnedOps> {
    const [list, persona, colors, sizes, animation] = await Promise.all([
        import('../process/moduleListOps'), import('../personaList'), import('../gui/colorscheme'), import('../gui/guisize'), import('../gui/animation'),
    ])
    return {
        setModuleGlobal: list.setModuleGlobal,
        editPersona: persona.editPersona as OwnedOps['editPersona'],
        refreshLook: (paths) => {
            if (paths.some((path) => COLOR_PATHS.includes(path))) {
                colors.updateTextThemeAndCSS()
            }
            if (paths.some((path) => SIZE_PATHS.includes(path))) {
                sizes.updateGuisize()
            }
            if (paths.includes('animationSpeed')) {
                animation.updateAnimationSpeed()
            }
        },
    }
}

export interface OwnedApplyContext {
    /** Whether the tap is still the live one: the key is held, no run of the conversation is live and the stored item is unchanged. */
    isLive: () => boolean
    /** Stores the decision of the card; false when the store refused it. `undo` is kept only on `applied`. */
    decide: (decision: IrisDecision, undo?: IrisUndoRecord) => boolean
    /** Whether the chat has room to keep `undo` on the applied card; without it no old value is kept. */
    hasRoom?: (undo: IrisUndoRecord) => boolean
    /** Set when nothing may change unless the old values can be kept: the card then stays pending (`no-undo-room`). */
    requireUndo?: true
    /** Loads the write operations; defaults to the real ones. */
    load?: () => Promise<OwnedOps>
    /** Loads the Studio History service a module or preset card writes through; defaults to the real one. */
    loadService?: () => Promise<OwnerHistoryService>
    /**
     * Set for an apply that nobody watches: it runs the write block in one save. A module is then open through the card's own
     * character, and is written only when its Studio History survives a restart.
     */
    inOneSave?: (block: () => HybridApplyResult) => Promise<HybridApplyResult>
}

function refusedNow(proposal: IrisOwnedProposal): boolean {
    return proposal.owner.k === 'settings' ? settingsRefused(proposal) : personaRefused(proposal)
}

function staleNow(proposal: IrisOwnedProposal): boolean {
    return proposal.owner.k === 'settings' ? settingsStale(proposal) : personaStale(proposal)
}

function write(proposal: IrisOwnedProposal, ops: OwnedOps): void {
    const db = DBState.db as unknown as Record<string, JsonValue>
    for (const change of proposal.changes) {
        if (change.kind === 'scalar') {
            db[change.path] = change.after
        } else if (change.kind === 'module') {
            ops.setModuleGlobal(change.id, change.after)
        } else if (change.kind === 'persona' && proposal.owner.k === 'persona') {
            if (!ops.editPersona(DBState.db, proposal.owner.id, change.path, change.after)) {
                console.error('Iris: A suggestion was applied but no persona held its id, so a value was not written.')
            }
        }
    }
    const written = proposal.changes.flatMap((change) => (change.kind === 'scalar' ? [change.path] : []))
    if (written.length > 0) {
        ops.refreshLook(written)
    }
}

/** Whether every change reads back as written; a mismatch is logged and never decided again. */
function readBack(proposal: IrisOwnedProposal): boolean {
    const db = DBState.db as unknown as Record<string, unknown>
    for (const change of proposal.changes) {
        if (change.kind === 'scalar' && db[change.path] !== change.after) {
            return false
        }
        if (change.kind === 'module') {
            const list: unknown = db.enabledModules
            if (!Array.isArray(list) || list.includes(change.id) !== change.after) {
                return false
            }
        }
    }
    return true
}

// ---------------------------------------------------------------- module and preset cards

type FieldChange = Extract<IrisOwnedChange, { kind: 'field' }>

/** The decision an applier outcome is stored as; null leaves the card pending. */
function decisionOf(outcome: IrisApplyOutcome): IrisDecision | null {
    switch (outcome.kind) {
        case 'applied': return 'applied'
        case 'partial': return 'partial'
        case 'stale': return 'stale'
        case 'failed': return 'failed'
        case 'discarded':
        case 'wrong-character':
            return null
    }
}

/** Everything a module or preset Apply loads on use, so the Studio graph stays out of the settings and persona Apply. */
async function loadStudio() {
    const [apply, listApply, history, phase, form, setters, targets, presetForm, switcher, review, historyModel, moduleCard, presetCard, presetTarget] = await Promise.all([
        import('./irisApply'),
        import('./irisListApply'),
        import('../studio/history/studioHistoryService.svelte'),
        import('../studio/history/ownerPhase'),
        import('../studio/assets/openModuleForm.svelte'),
        import('../studio/edit/studioSetters'),
        import('../studio/edit/ownerTargets'),
        import('../studio/edit/openPresetForm.svelte'),
        import('../studio/studioSwitch.svelte'),
        import('./irisReview.svelte'),
        import('../studio/history/historyModel'),
        import('./irisModuleProposal'),
        import('./irisPresetProposal'),
        import('../studio/edit/presetTarget'),
    ])
    return { apply, listApply, history, phase, form, setters, targets, presetForm, switcher, review, historyModel, moduleCard, presetCard, presetTarget }
}

type Studio = Awaited<ReturnType<typeof loadStudio>>

/**
 * A reader that resolves the owner again on every call: a Studio write replaces the module or preset row (or the active
 * preset's live fields), so a reader bound to the row it saw first would read the old values back as a failed write.
 */
function currentReader(first: LiveReader, resolve: () => LiveReader | null): LiveReader {
    let last = first
    return new Proxy(first, {
        get: (_target, key) => {
            last = resolve() ?? last
            const value: unknown = Reflect.get(last, key)
            return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(last) : value
        },
    })
}

/** Whether every field still holds what the card was made against. */
function fieldsStale(changes: readonly FieldChange[], reader: LiveReader): boolean {
    return changes.some((change) => {
        const reading = reader.field(change.path)
        return reading.had !== change.before.had || (reading.had === true && change.before.had && reading.value !== change.before.value)
    })
}

/**
 * Writes the field changes, one Studio History step each, all or nothing, and reads them back: `applied` when every field holds
 * its new value, `failed` when every one holds its old value, `partial` otherwise.
 */
function writeFields(changes: readonly FieldChange[], studio: Studio, service: OwnerHistoryService, owner: OwnerKey, reader: LiveReader): IrisApplyOutcome {
    const reachable = studio.switcher.studioVisitKind() !== null
    const banner = studio.history.historyBannerText(service.view(owner).banner)
    const before = changes.map((change) => reader.field(change.path))
    const labels = changes.map((change) => change.arg)
    let transaction = { ok: false }
    try {
        transaction = studio.apply.runIrisTransaction(service, owner, changes.map((change) => ({
            write: () => service.editField(owner, change.path, change.after, { coalesceKey: null, reportStep: true }),
        })))
    } catch {
        transaction = { ok: false }
    }
    try {
        service.closeOpenStep(owner)
    } catch {
        // The steps stand whether or not the open step closed.
    }
    try {
        const now = changes.map((change) => reader.field(change.path))
        const allAfter = now.every((reading, at) => reading.had === true && reading.value === changes[at].after)
        if (transaction.ok && allAfter) {
            return { kind: 'applied', labels, studioReachable: reachable, banner }
        }
        const changed = labels.filter((_, at) => !studio.historyModel.fieldValueEquals(now[at], before[at]))
        return changed.length === 0 ? { kind: 'failed' } : { kind: 'partial', labels: changed, studioReachable: reachable }
    } catch {
        return { kind: 'partial', labels, studioReachable: reachable }
    }
}

type TemplateChange = Extract<IrisOwnedChange, { kind: 'template' }>

/** The Studio field path of a preset's prompt template (the one `promptTemplateOps` registers; named here so the template ops stay out of the settings Apply's load). */
const TEMPLATE_PATH = 'presetPromptTemplate' as const

/** Whether the live template still reads exactly as the card was made against it. */
function templateStale(change: TemplateChange, reader: LiveReader): boolean {
    const reading = reader.field(TEMPLATE_PATH)
    return reading.had !== true || !Array.isArray(reading.value) || !sameJsonValue(toPlainJson(reading.value), change.before)
}

/**
 * Writes the whole next prompt template as one Studio History step and reads it back: `applied` when the template holds the new
 * list, `failed` when it still holds the old one, `partial` otherwise.
 */
function writeTemplate(change: TemplateChange, studio: Studio, service: OwnerHistoryService, owner: OwnerKey, reader: LiveReader): IrisApplyOutcome {
    const reachable = studio.switcher.studioVisitKind() !== null
    const banner = studio.history.historyBannerText(service.view(owner).banner)
    const labels = ['promptTemplate']
    let transaction = { ok: false }
    try {
        transaction = studio.apply.runIrisTransaction(service, owner, [{
            write: () => service.editField(owner, TEMPLATE_PATH, structuredClone(change.after) as JsonValue[], { coalesceKey: null, reportStep: true }),
        }])
    } catch {
        transaction = { ok: false }
    }
    try {
        service.closeOpenStep(owner)
    } catch {
        // The step stands whether or not the open step closed.
    }
    try {
        const now = reader.field(TEMPLATE_PATH)
        const holds = (list: readonly JsonValue[]): boolean => now.had === true && Array.isArray(now.value) && sameJsonValue(toPlainJson(now.value), list)
        if (transaction.ok && holds(change.after)) {
            return { kind: 'applied', labels, studioReachable: reachable, banner }
        }
        return holds(change.before) ? { kind: 'failed' } : { kind: 'partial', labels, studioReachable: reachable }
    } catch {
        return { kind: 'partial', labels, studioReachable: reachable }
    }
}

/** A plain copy of the preset's regex scripts as they read now, or undefined when they are not a list that has a JSON form. */
function regexRowsNow(studio: Studio, id: string): unknown[] | undefined {
    try {
        const rows = toPlainJson(studio.presetTarget.presetRegexRows(id))
        return Array.isArray(rows) ? rows : undefined
    } catch {
        return undefined
    }
}

/** The record stored with a card that was applied: the old values when they can be built and fit, else not kept. */
function keptOrNot(record: IrisUndoRecord | null, context: OwnedApplyContext): IrisUndoRecord {
    return record !== null && context.hasRoom?.(record) === true ? record : notKept()
}

/**
 * Applies a module or preset proposal after the person's tap. Block (a) re-checks the proposal against its kind's allow-list and
 * the live refusals; a refusal leaves the card pending and decides nothing, as does a preset a restore holds. A module that is
 * a store2 stub, or that no selected character attaches, answers `not-open`. Block (b) compares each `before` with the live
 * value; a difference settles the card `stale`. A background embedding is written only when its review was ticked, consumed here.
 * Then the writes run (a module inside its write grant) and the outcome is decided from the read-back. A preset card that
 * requires Undo answers `no-undo-room` before anything is written when its old values might not fit.
 */
async function applyStudioOwned(proposal: IrisOwnedProposal, context: OwnedApplyContext): Promise<HybridApplyResult> {
    const studio = await loadStudio()
    const isModule = proposal.owner.k === 'module'
    const id = proposal.owner.k === 'module' || proposal.owner.k === 'preset' ? proposal.owner.id : ''
    const owner: OwnerKey = isModule ? studio.phase.moduleOwnerKey(id) : studio.phase.presetOwnerKey(id)
    let service: OwnerHistoryService
    try {
        service = await (context.loadService ?? studio.history.loadStudioHistoryService)()
        await service.whenReady(owner)
    } catch (error) {
        console.error('Iris: The Studio history could not be loaded for a suggestion:', error)
        return { kind: 'ignored' }
    }
    const block = (): HybridApplyResult => {
        if (!context.isLive()) {
            return { kind: 'ignored' }
        }
        let reader: LiveReader
        if (isModule) {
            const holder = studio.moduleCard.moduleHolderOf(id)
            if (studio.moduleCard.moduleRefused(proposal)) {
                return { kind: 'ignored' }
            }
            if (holder.kind === 'stub') {
                return { kind: 'not-open' }
            }
            if (holder.kind !== 'resident') {
                return { kind: 'ignored' }
            }
            if (studio.moduleCard.moduleOpenState(holder.module, context.inOneSave === undefined || proposal.owner.k !== 'module' ? undefined : proposal.owner.cha) !== 'open') {
                return { kind: 'not-open' }
            }
            reader = currentReader(studio.setters.createModuleLiveReader(holder.module), () => {
                const now = studio.moduleCard.moduleHolderOf(id)
                return now.kind === 'resident' ? studio.setters.createModuleLiveReader(now.module) : null
            })
        } else {
            if (studio.presetCard.presetRefused(proposal) || studio.presetForm.presetWriteGated(id)) {
                return { kind: 'ignored' }
            }
            const resolved = studio.targets.resolveOwnerTarget(owner, () => null)
            if (resolved.ok === false) {
                return { kind: 'ignored' }
            }
            reader = currentReader(studio.targets.liveReaderOf(resolved.target), () => {
                const now = studio.targets.resolveOwnerTarget(owner, () => null)
                return now.ok === true ? studio.targets.liveReaderOf(now.target) : null
            })
        }
        if (!service.view(owner).editable || (isModule && context.inOneSave !== undefined && !studio.apply.unattendedMayWrite(service.view(owner)))) {
            return { kind: 'ignored' }
        }
        const fields = proposal.changes.filter((change): change is FieldChange => change.kind === 'field')
        const list = proposal.changes.find((change): change is Extract<IrisOwnedChange, { kind: 'list' }> => change.kind === 'list')
        const template = proposal.changes.find((change): change is TemplateChange => change.kind === 'template')
        if (fields.length + (list === undefined ? 0 : 1) + (template === undefined ? 0 : 1) !== proposal.changes.length) {
            return { kind: 'ignored' }
        }
        if (studio.review.needsReview(proposal) && !studio.review.reviewReady(proposal)) {
            return { kind: 'ignored' }
        }
        if ((fields.length > 0 && fieldsStale(fields, reader)) || (template !== undefined && templateStale(template, reader))) {
            return context.decide('stale') ? { kind: 'decided', decision: 'stale', outcome: null } : { kind: 'ignored' }
        }
        const rowsBefore = !isModule && list !== undefined ? regexRowsNow(studio, id) : undefined
        if (context.requireUndo === true && !isModule) {
            const bound = undoUpperBound(proposal, rowsBefore)
            if (bound === null || context.hasRoom?.(bound) !== true) {
                return { kind: 'no-undo-room' }
            }
        }
        if (studio.review.needsReview(proposal) && !studio.review.takeReviewConfirmation(proposal)) {
            return { kind: 'ignored' }
        }
        let outcome: IrisApplyOutcome = { kind: 'failed' }
        const run = (): void => {
            if (list !== undefined) {
                outcome = studio.listApply.applyListProposal(list.proposal, {
                    service,
                    owner,
                    reader,
                    run: studio.apply.runIrisTransaction,
                    banner: studio.history.historyBannerText(service.view(owner).banner),
                    studioReachable: studio.switcher.studioVisitKind() !== null,
                })
            } else if (template !== undefined) {
                outcome = writeTemplate(template, studio, service, owner, reader)
            } else {
                outcome = writeFields(fields, studio, service, owner, reader)
            }
        }
        try {
            if (isModule) {
                if (!studio.form.withModuleWriteGrant(id, run)) {
                    return { kind: 'ignored' }
                }
            } else {
                run()
            }
        } catch (error) {
            console.error('Iris: A suggestion could not be written:', error)
            return { kind: 'ignored' }
        }
        const decision = decisionOf(outcome)
        if (decision === null) {
            return { kind: 'ignored' }
        }
        let undo: IrisUndoRecord | undefined
        if (decision === 'applied' && !isModule) {
            const rowsAfter = list === undefined ? undefined : regexRowsNow(studio, id)
            const lists = rowsBefore === undefined || rowsAfter === undefined ? undefined : { before: rowsBefore, after: rowsAfter }
            undo = keptOrNot(undoRecordOf(proposal, lists), context)
        }
        return context.decide(decision, undo) ? { kind: 'decided', decision, outcome: null } : { kind: 'ignored' }
    }
    return context.inOneSave === undefined ? block() : await context.inOneSave(block)
}

/**
 * Applies a frozen owned proposal after the person's tap. Block (a) re-checks every change against its kind's allow-list and
 * the live refusals; a refusal leaves the card pending and decides nothing. Block (b) compares each `before` with the live
 * value; a difference settles the card `stale`. For the settings and a persona the outcome is then decided, and only when it was
 * stored are the values written; a module or a preset is written first and decided from the read-back. The settings, a
 * persona and a preset keep their old values on the decided card when they fit.
 */
export async function applyOwnedCard(proposal: IrisOwnedProposal, context: OwnedApplyContext): Promise<HybridApplyResult> {
    if (proposal.owner.k === 'module' || proposal.owner.k === 'preset') {
        return await applyStudioOwned(proposal, context)
    }
    const ops = await (context.load ?? loadOwnedOps)()
    const block = (): HybridApplyResult => {
        if (!context.isLive()) {
            return { kind: 'ignored' }
        }
        if (refusedNow(proposal)) {
            return { kind: 'ignored' }
        }
        if (staleNow(proposal)) {
            return context.decide('stale') ? { kind: 'decided', decision: 'stale', outcome: null } : { kind: 'ignored' }
        }
        const undo = keptOrNot(undoRecordOf(proposal), context)
        if (context.requireUndo === true && undo.kept === false) {
            return { kind: 'no-undo-room' }
        }
        if (!context.decide('applied', undo)) {
            return { kind: 'ignored' }
        }
        try {
            write(proposal, ops)
        } catch (error) {
            console.error('Iris: A suggestion was decided but its values could not all be written:', error)
        }
        if (!readBack(proposal)) {
            console.error('Iris: A suggestion was applied but a value did not read back as written.')
        }
        return { kind: 'decided', decision: 'applied', outcome: null }
    }
    return context.inOneSave === undefined ? block() : await context.inOneSave(block)
}

// ---------------------------------------------------------------- Undo

/**
 * `undone`: every changed value reads as before the card. `changed`: a value is no longer the applied one, so nothing was
 * written. `failed`: the old values could not be written. `ignored`: there is nothing to undo here.
 */
export type IrisUndoResult = 'undone' | 'changed' | 'failed' | 'ignored'

export interface OwnedUndoContext {
    /** Whether the stored card is unchanged and its conversation can be written. */
    isLive: () => boolean
    requestSave: () => void
    load?: () => Promise<OwnedOps>
    loadService?: () => Promise<OwnerHistoryService>
}

/** Writes the old settings or persona values back. A module that may no longer be switched refuses the whole Undo before the first write. */
function undoDirect(item: DecidedIrisItem, changes: readonly IrisUndoChange[], ops: OwnedOps): boolean {
    if (changes.some((change) => change.k === 'module' && moduleRefusal(change.id) !== null)) {
        return false
    }
    const db = DBState.db as unknown as Record<string, JsonValue>
    const written: IrisScalarSettingKey[] = []
    for (const change of changes) {
        if (change.k === 'module') {
            ops.setModuleGlobal(change.id, change.old)
        } else if (change.k === 'value' && item.tool === IRIS_PERSONA_TOOL && item.target.k === 'persona') {
            if (!change.had || typeof change.old !== 'string' || !ops.editPersona(DBState.db, item.target.id, IRIS_PERSONA_ARGS[change.key as IrisPersonaArg], change.old)) {
                return false
            }
        } else if (change.k === 'value' && item.tool === IRIS_SETTINGS_TOOL) {
            if (change.had) {
                db[change.key] = change.old
            } else {
                delete db[change.key]
            }
            written.push(change.key as IrisScalarSettingKey)
        }
    }
    if (written.length > 0) {
        ops.refreshLook(written)
    }
    return true
}

/**
 * The history writes that put a preset's old values back: one per field, one for the whole template, one list step for the
 * regex scripts. Null when a stored list change does not rebuild the list its fingerprint names.
 */
function presetUndoWrites(changes: readonly IrisUndoChange[], studio: Studio, service: OwnerHistoryService, id: string, owner: OwnerKey): { write: () => StudioResult }[] | null {
    const writes: { write: () => StudioResult }[] = []
    for (const change of changes) {
        if (change.k === 'value') {
            const path = IRIS_PRESET_FIELDS[change.key as IrisPresetArg]
            writes.push({
                write: () => change.had
                    ? service.editField(owner, path, change.old as string | number, { coalesceKey: null, reportStep: true })
                    : service.clearField(owner, path),
            })
            continue
        }
        if (change.k !== 'list') {
            return null
        }
        let live: unknown
        if (change.key === 'regex') {
            live = studio.presetTarget.presetRegexRows(id)
        } else {
            const reading = studio.presetTarget.readPresetField(id, TEMPLATE_PATH)
            live = reading.had === true ? reading.value : undefined
        }
        if (!Array.isArray(live) || change.at + change.drop > live.length) {
            return null
        }
        const old = toPlainJson([...live.slice(0, change.at), ...change.rows, ...live.slice(change.at + change.drop)]) as JsonValue[]
        if (undoFingerprint(old) !== change.old) {
            return null
        }
        if (change.key === 'promptTemplate') {
            writes.push({ write: () => service.editField(owner, TEMPLATE_PATH, old, { coalesceKey: null, reportStep: true }) })
            continue
        }
        writes.push({
            write: () => {
                service.closeOpenStep(owner)
                return service.objEdit(owner, () => ({
                    ok: true,
                    label: { kind: 'obj', list: 'regex', action: 'replace', name: null },
                    drafts: [
                        ...Array.from({ length: change.drop }, () => ({ op: 'objRemove' as const, list: 'regex' as const, index: change.at })),
                        ...change.rows.map((row, k) => ({ op: 'objInsert' as const, list: 'regex' as const, index: change.at + k, entry: toPlainJson(row) as object })),
                    ],
                    coalesceKey: null,
                }), { reportStep: true })
            },
        })
    }
    return writes
}

/** The card's state now; only `offered` may be written. */
type StateReader = (item: DecidedIrisItem) => IrisUndoState | null

/** The refusal an Undo answers before writing anything, or null when it may write. */
function undoRefusal(item: DecidedIrisItem, context: OwnedUndoContext, stateOf: StateReader): IrisUndoResult | null {
    if (!context.isLive()) {
        return 'ignored'
    }
    const state = stateOf(item)
    if (state === null || state === 'not-kept') {
        return 'ignored'
    }
    return state === 'offered' ? null : 'changed'
}

/** Saves, tells the card lists to look again and reports whether every value now reads as before the card. */
function settleUndo(item: DecidedIrisItem, context: OwnedUndoContext, stateOf: StateReader, raise: () => void, written: boolean): IrisUndoResult {
    context.requestSave()
    raise()
    return written && stateOf(item) === 'back' ? 'undone' : 'failed'
}

/**
 * Puts back the values an applied card replaced, after the person's tap. Everything after the loads runs in one synchronous
 * block: the card must read `offered`, then all its values are written (a preset through Studio History, all or nothing), and
 * it must then read `back`. The conversation is never written.
 */
export async function undoOwnedCard(item: DecidedIrisItem, context: OwnedUndoContext): Promise<IrisUndoResult> {
    const record = readUndo(item)
    if (record === null || record === 'not-kept') {
        return 'ignored'
    }
    const [{ undoStateOf }, { raiseIrisUndoSignal }] = await Promise.all([import('./irisUndoState'), import('./irisUndoSignal.svelte')])
    if (item.target.k !== 'preset') {
        const ops = await (context.load ?? loadOwnedOps)()
        const refusal = undoRefusal(item, context, undoStateOf)
        if (refusal !== null) {
            return refusal
        }
        let written = false
        try {
            written = undoDirect(item, record.changes, ops)
        } catch (error) {
            console.error('Iris: A suggestion could not be undone:', error)
        }
        return settleUndo(item, context, undoStateOf, raiseIrisUndoSignal, written)
    }
    const id = item.target.id
    const studio = await loadStudio()
    const owner = studio.phase.presetOwnerKey(id)
    let service: OwnerHistoryService
    try {
        service = await (context.loadService ?? studio.history.loadStudioHistoryService)()
        await service.whenReady(owner)
    } catch (error) {
        console.error('Iris: The Studio history could not be loaded for an Undo:', error)
        return 'failed'
    }
    const refusal = undoRefusal(item, context, undoStateOf)
    if (refusal !== null) {
        return refusal
    }
    if (studio.presetForm.presetWriteGated(id) || !service.view(owner).editable) {
        return 'failed'
    }
    let written = false
    try {
        const writes = presetUndoWrites(record.changes, studio, service, id, owner)
        written = writes !== null && studio.apply.runIrisTransaction(service, owner, writes).ok
        service.closeOpenStep(owner)
    } catch (error) {
        console.error('Iris: A suggestion could not be undone:', error)
    }
    return settleUndo(item, context, undoStateOf, raiseIrisUndoSignal, written)
}
