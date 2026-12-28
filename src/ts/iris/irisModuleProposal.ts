/**
 * An Iris suggestion to change one module the open character holds: its name, description, background embedding or custom
 * toggle, or its lorebook or regex scripts. The model's arguments are parsed, then read against the module (found by its stable
 * id) into one frozen proposal that the card shows and Apply writes. Nothing here writes. Only the four fields of
 * `IRIS_MODULE_FIELDS` and the two lists can change: never `lowLevelAccess`, `namespace`, `hideIcon` or `mcp`, so a card never
 * changes which rows answer to a reference or what runs on a module. Loaded only by dynamic import.
 */
import { language } from 'src/lang'
import { DBState, selIdState } from '../stores.svelte'
import { isModuleStub } from '../storage/moduleStub'
import { acquireModule } from '../storage/store2/moduleAcquire'
import type { RisuModule } from '../process/modules'
import { matchesModuleRef } from '../process/moduleRefs'
import { listable, listableModules, moduleRefsOf } from '../process/mcp/appdata/appDataAdmit'
import { moduleScopeDetail } from '../process/mcp/appdata/appDataModules'
import { resolveModule } from '../process/mcp/appdata/appDataResolve'
import { MODULE_PRIVATE, MODULE_SCOPE, REFUSAL, UNATTENDED_MODULE_PRIVATE, privateGrantsOf } from '../process/mcp/appdata/appDataRun'
import type { ToolLoopState } from '../process/request/toolLoop'
import { createModuleLiveReader } from '../studio/edit/studioSetters'
import {
    IRIS_MODULE_LORE_TOOL, IRIS_MODULE_REGEX_TOOL, IRIS_MODULE_TOOL, type IrisCardTarget, type PendingIrisItem,
} from '../process/utility/conversations/irisCards'
import { ownedFpOf } from './irisCardFacts'
import { IRIS_MAX_CHARS } from './irisDialogue'
import { parseListArgs, snapshotListOnReader } from './irisListProposal'
import {
    IRIS_MODULE_FIELDS, IRIS_PERSONA_NAME_MAX, type IrisModuleArg, type IrisOwnedChange, type IrisOwnedProposal,
} from './irisOwnedKind'

export type ModuleRefusal = { ok: false, error: string }

export type ParsedModuleFields = { entries: readonly { arg: IrisModuleArg, text: string }[] }

const ARGUMENT_NAMES = Object.keys(IRIS_MODULE_FIELDS) as IrisModuleArg[]

/** The name of a module card is held to the same one-line limit as a persona's. */
const NAME_MAX = IRIS_PERSONA_NAME_MAX

let proposalSeq = 0

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function refuse(error: string): ModuleRefusal {
    return { ok: false, error }
}

/** The text of one of the run's fixed refusals without its `Error: ` head, which the tool's own refusal shape adds. */
function bare(text: string): string {
    return text.replace(/^Error: /, '')
}

/** What the module of an id is now: none or several rows hold it, a store2 stub, or the resident module. */
export type ModuleHolder = { kind: 'gone' } | { kind: 'stub' } | { kind: 'resident', module: RisuModule }

/** The one module row that holds `id`, if exactly one object row does. */
export function moduleHolderOf(id: string): ModuleHolder {
    const rows: unknown = DBState.db.modules
    const listed = Array.isArray(rows) ? listableModules(rows).find((item) => item.id === id) : undefined
    if (listed === undefined) {
        return { kind: 'gone' }
    }
    return isModuleStub(listed.module) ? { kind: 'stub' } : { kind: 'resident', module: listed.module }
}

/**
 * Checks the model's arguments for a module field card (the module is already resolved). Any key but the four fields is refused,
 * so Low Level Access, the namespace, the hidden icon and the MCP server can never be named.
 */
export function parseModuleFieldArgs(args: unknown): { ok: true, parsed: ParsedModuleFields } | ModuleRefusal {
    if (!isRecord(args)) {
        return refuse('The arguments must be an object.')
    }
    for (const key of Object.keys(args)) {
        if (!(ARGUMENT_NAMES as string[]).includes(key)) {
            return refuse(`"${key}" cannot be suggested. The fields are: ${ARGUMENT_NAMES.join(', ')}.`)
        }
    }
    const entries: { arg: IrisModuleArg, text: string }[] = []
    for (const arg of ARGUMENT_NAMES) {
        const given = args[arg]
        if (given === undefined) {
            continue
        }
        if (typeof given !== 'string') {
            return refuse(`"${arg}" must be a string.`)
        }
        if (arg === 'name' && (given.trim() === '' || /[\r\n]/.test(given) || given.length > NAME_MAX)) {
            return refuse(`"name" must be one line of at most ${NAME_MAX} characters.`)
        }
        if (given.length > IRIS_MAX_CHARS) {
            return refuse(`"${arg}" is too long to suggest in one step.`)
        }
        entries.push({ arg, text: given })
    }
    if (entries.length === 0) {
        return refuse(`Name at least one field to change: ${ARGUMENT_NAMES.join(', ')}.`)
    }
    return { ok: true, parsed: { entries } }
}

function deepFreeze<T extends object>(value: T): T {
    for (const inner of Object.values(value)) {
        if (typeof inner === 'object' && inner !== null && !Object.isFrozen(inner)) {
            deepFreeze(inner)
        }
    }
    return Object.freeze(value)
}

function nameOf(module: RisuModule): string {
    return typeof module.name === 'string' && module.name !== '' ? module.name : language.iris.scriptUnnamed
}

/** Why a module card cannot be rebuilt: `gone` (no single row), `stub` (not loaded) or `changed` (the module differs from the suggestion). */
export type ModuleSnapshotRefusal = ModuleRefusal & { reason: 'gone' | 'stub' | 'changed' }

function inRefusal(holder: ModuleHolder): ModuleSnapshotRefusal | null {
    if (holder.kind === 'gone') {
        return { ok: false, error: 'That module cannot be changed from here.', reason: 'gone' }
    }
    return holder.kind === 'stub' ? { ok: false, error: 'That module is not loaded, so it cannot be changed from here.', reason: 'stub' } : null
}

/** Reads the parsed fields against the module with this id and freezes the result; a field that already holds the new text is refused. */
export function snapshotModuleFields(id: string, cha: string, parsed: ParsedModuleFields): { ok: true, proposal: IrisOwnedProposal } | ModuleSnapshotRefusal {
    const holder = moduleHolderOf(id)
    const gone = inRefusal(holder)
    if (gone !== null || holder.kind !== 'resident') {
        return gone ?? { ok: false, error: 'That module cannot be changed from here.', reason: 'gone' }
    }
    const reader = createModuleLiveReader(holder.module)
    const changes: IrisOwnedChange[] = []
    for (const { arg, text } of parsed.entries) {
        const path = IRIS_MODULE_FIELDS[arg]
        const reading = reader.field(path)
        if (reading.had === 'foreign') {
            return { ok: false, error: `The module's ${arg} cannot be changed from here.`, reason: 'changed' }
        }
        if (reading.had === true && reading.value === text) {
            return { ok: false, error: `The module's ${arg} already holds this text.`, reason: 'changed' }
        }
        if (reading.had === true && typeof reading.value !== 'string') {
            return { ok: false, error: `The module's ${arg} cannot be changed from here.`, reason: 'changed' }
        }
        changes.push({ kind: 'field', arg, path, before: reading.had === true ? { had: true, value: String(reading.value) } : { had: false }, after: text })
    }
    proposalSeq += 1
    return { ok: true, proposal: deepFreeze({ id: `iris-owned-module-${proposalSeq}`, tool: IRIS_MODULE_TOOL, owner: { k: 'module', id, cha }, ownerName: nameOf(holder.module), changes }) }
}

/** Reads the parsed list changes (lorebook or regex scripts) against the module with this id and freezes the result. */
export function snapshotModuleList(tool: string, id: string, cha: string, args: unknown): { ok: true, proposal: IrisOwnedProposal } | ModuleSnapshotRefusal | (ModuleRefusal & { reason: 'unusable' }) {
    const holder = moduleHolderOf(id)
    const gone = inRefusal(holder)
    if (gone !== null || holder.kind !== 'resident') {
        return gone ?? { ok: false, error: 'That module cannot be changed from here.', reason: 'gone' }
    }
    const list = tool === IRIS_MODULE_LORE_TOOL ? 'globalLore' : 'customscript'
    const owner = { chaId: '', name: nameOf(holder.module) }
    if (isRecord(args) && Object.hasOwn(args, 'id')) {
        return { ok: false, error: '"id" cannot be given here; name the module with "module".', reason: 'unusable' }
    }
    const parsed = parseListArgs(list, args, owner)
    if (parsed.ok === false) {
        return { ok: false, error: parsed.error, reason: 'unusable' }
    }
    const snapshot = snapshotListOnReader(createModuleLiveReader(holder.module), { key: '', chaId: '', characterName: owner.name }, parsed.parsed)
    if (snapshot.ok === false) {
        return { ok: false, error: snapshot.error, reason: 'changed' }
    }
    proposalSeq += 1
    return { ok: true, proposal: deepFreeze({ id: `iris-owned-module-${proposalSeq}`, tool, owner: { k: 'module', id, cha }, ownerName: owner.name, changes: [{ kind: 'list', proposal: snapshot.proposal }] }) }
}

/** Whether `tool` is one of the two module list tools (lorebook or regex). */
function isListTool(tool: string): boolean {
    return tool === IRIS_MODULE_LORE_TOOL || tool === IRIS_MODULE_REGEX_TOOL
}

/**
 * Rebuilds the frozen proposal of a stored module item from its stored arguments against the live module: a parse refusal is
 * `unusable`, a module no single row holds is `unusable`, a store2 stub is `stub`, and a snapshot refusal is `changed`.
 */
export function rebuildModuleCard(item: PendingIrisItem, args: unknown): { ok: true, proposal: IrisOwnedProposal } | { ok: false, reason: 'unusable' | 'changed' | 'stub' } {
    if (item.target.k !== 'module') {
        return { ok: false, reason: 'unusable' }
    }
    const { id, cha } = item.target
    if (isListTool(item.tool)) {
        const made = snapshotModuleList(item.tool, id, cha, args)
        if (made.ok === true) {
            return made
        }
        return { ok: false, reason: made.reason === 'changed' ? 'changed' : made.reason === 'stub' ? 'stub' : 'unusable' }
    }
    const parsed = parseModuleFieldArgs(args)
    if (parsed.ok === false) {
        return { ok: false, reason: 'unusable' }
    }
    const made = snapshotModuleFields(id, cha, parsed.parsed)
    if (made.ok === true) {
        return made
    }
    return { ok: false, reason: made.reason === 'gone' ? 'unusable' : made.reason }
}

/**
 * Whether a frozen module proposal may still be written: only the four module fields (each by its own path) or one list of the
 * right kind, for one module that exactly one non-stub row holds.
 */
export function moduleRefused(proposal: IrisOwnedProposal): boolean {
    if (proposal.owner.k !== 'module' || moduleHolderOf(proposal.owner.id).kind === 'gone') {
        return true
    }
    const listTool = isListTool(proposal.tool)
    if (proposal.tool !== IRIS_MODULE_TOOL && !listTool) {
        return true
    }
    return proposal.changes.length === 0 || proposal.changes.some((change) => {
        if (change.kind === 'list') {
            return !listTool || change.proposal.list !== (proposal.tool === IRIS_MODULE_LORE_TOOL ? 'globalLore' : 'customscript')
        }
        return change.kind !== 'field' || listTool || !Object.hasOwn(IRIS_MODULE_FIELDS, change.arg) || IRIS_MODULE_FIELDS[change.arg as IrisModuleArg] !== change.path
    })
}

/**
 * Whether the module is open for a write now: `open` when the selected character is a resident, listable, non-private slot that
 * attaches it (by id or namespace), `private` when the selected one attaches it but is private, and `closed` otherwise. Any
 * selected character that attaches the module counts, not only the one the card was made through. With `chaId` (an apply
 * that nobody watches) that character is judged instead of the selected one.
 */
export function moduleOpenState(module: { id: string, namespace?: unknown }, chaId?: string): 'open' | 'private' | 'closed' {
    const slots = DBState.db.characters ?? []
    const slot = chaId === undefined ? slots[selIdState.selId] : slots.find((candidate) => candidate?.chaId === chaId)
    if (slot === undefined || slot === null || !listable(slot, slots)) {
        return 'closed'
    }
    const stub: unknown = (slot as { coldstorage?: unknown }).coldstorage
    if (typeof stub === 'string' && stub !== '') {
        return 'closed'
    }
    const attached = matchesModuleRef({ id: module.id, namespace: typeof module.namespace === 'string' ? module.namespace : undefined }, new Set(moduleRefsOf(slot.modules)))
    if (!attached) {
        return 'closed'
    }
    return slot.license === 'private' ? 'private' : 'open'
}

export type ModuleDraft =
    | { ok: true, target: IrisCardTarget, args: Record<string, unknown>, fp: string }
    | ModuleRefusal

/**
 * Drafts the card of one module tool call: resolves the module over the listable modules and the run's module scope, finds the
 * character the card is made through, parses the rest of the arguments and reads them against the module. Nothing is written.
 * An unattended run loads a module that is a store2 stub for the length of the call.
 */
export async function draftModuleCard(tool: string, args: unknown, loop: ToolLoopState): Promise<ModuleDraft> {
    if (!isRecord(args) || typeof args.module !== 'string' || args.module === '') {
        return refuse('"module" is required: the id or name of a module that app_list (kind module) returns.')
    }
    const modules: unknown = DBState.db.modules
    const rows: readonly unknown[] = Array.isArray(modules) ? modules : []
    const detail = await moduleScopeDetail(loop, DBState.db.characters ?? [], rows, { db: DBState.db, privateGranted: privateGrantsOf(loop) })
    const resolved = resolveModule(args.module, rows, detail.scope)
    switch (resolved.status) {
        case 'none':
            return refuse(bare(REFUSAL))
        case 'ambiguous':
        case 'ambiguous-listed':
            return refuse(`Several modules match that name; use the id of one of: ${resolved.ids.slice(0, 20).join(', ')}`)
        case 'out-of-scope':
            return refuse(bare(detail.privatePending ? (loop.unattended === undefined ? MODULE_PRIVATE : UNATTENDED_MODULE_PRIVATE) : MODULE_SCOPE))
        case 'in-scope':
            break
    }
    const id = resolved.item.id
    const cha = detail.holders.get(id)
    if (cha === undefined) {
        return refuse(bare(MODULE_SCOPE))
    }
    let release: (() => void) | undefined
    if (loop.unattended !== undefined && moduleHolderOf(id).kind === 'stub') {
        try {
            release = (await acquireModule(id))?.release
        } catch (error) {
            console.error('Iris: A module could not be loaded for a suggestion:', error)
            return refuse('That module could not be loaded, so it cannot be changed from here.')
        }
    }
    try {
        const { module: _module, ...fields } = args
        let made: { ok: true, proposal: IrisOwnedProposal } | ModuleRefusal
        if (isListTool(tool)) {
            made = snapshotModuleList(tool, id, cha, fields)
        } else {
            const parsed = parseModuleFieldArgs(fields)
            if (parsed.ok === false) {
                return parsed
            }
            made = snapshotModuleFields(id, cha, parsed.parsed)
        }
        if (made.ok === false) {
            return made
        }
        return { ok: true, target: { k: 'module', id, cha }, args: fields, fp: ownedFpOf(made.proposal) }
    } finally {
        release?.()
    }
}
