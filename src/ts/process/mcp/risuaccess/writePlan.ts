/**
 * The planner and the shared entry operations of the 13 mutating `internal:risuai` tools. The planner runs
 * the write rules against the live database before the approval is asked: bad input and an impossible call are
 * refused with an `Error` text and no dialog, and a call that may go ahead yields the structured approval and the
 * binding the handler compares right before it applies. The handlers re-run the same entry operations on live
 * data, so the preview and the write cannot disagree. The planner never writes and never throws.
 */
import type { ToolApprovalActionPart } from 'src/ts/alert'
import type { character, customscript, groupChat, loreBook } from 'src/ts/storage/database.svelte'
import type { RisuModule } from 'src/ts/process/modules'
import { isModuleStub } from 'src/ts/storage/moduleStub'
import { DBState } from 'src/ts/stores.svelte'
import type { RunSubject } from '../../chatOrigin'
import { RISUACCESS_WRITE_TOOLS, type EntryBinding, type WriteBinding } from './approvalBinding'
import { CharacterMatchError, getCharacter } from './utils'
import { renderApproval, type ApprovalEntry, type ApprovalPlan } from './writeApproval'
import {
    addressEntry, assetDisplayName, entryFingerprint, loreDisplayName, parseWriteArgs, regexDisplayName, regexMergeProblem,
    type WriteArgs,
} from './writeRules'

export type WritePlan =
    | { ok: false, error: string }
    | { ok: true, action: ToolApprovalActionPart[], summary: string, binding: WriteBinding, target: { kind: string, id: string } }

export const GROUP_REFUSAL = 'Error: The id pointed to a group chat, not a character.'
export const CHARACTER_LUA_REFUSAL = 'Error: User must first change the first trigger type to Lua manually.'
export const MODULE_LUA_REFUSAL = 'Error: User must first change the trigger type to Lua manually.'

export const characterNotFound = (id: string): string => `Error: Character with ID ${id} not found.`
export const moduleNotFound = (id: string): string => `Error: Module with ID ${id} not found.`

/** The lists an entry tool addresses: lorebooks, regex scripts or additional assets. */
export type EntryKind = 'lorebook' | 'regex' | 'asset'

export function entryKindOf(tool: string): EntryKind | null {
    if (/lorebook$/.test(tool)) return 'lorebook'
    if (/regex-scripts?$/.test(tool)) return 'regex'
    if (/additional-assets$/.test(tool)) return 'asset'
    return null
}

export type EntryLocation =
    | { ok: false, error: string }
    | { ok: true, mode: 'create', binding: 'absent' }
    | { ok: true, mode: 'existing', index: number, binding: { index: number, fingerprint: string } }

const LABELS: Readonly<Record<EntryKind, string>> = { lorebook: 'Lorebook entry', regex: 'Regex script', asset: 'Additional asset' }

function locate<T>(list: readonly T[], display: (entry: T) => string, kind: EntryKind, tool: string, args: WriteArgs): EntryLocation {
    const name = (kind === 'asset' ? args.assetName : args.name) ?? ''
    const address = addressEntry(list, display, LABELS[kind], {
        name, index: args.index, create: args.create, newName: args.newName, canCreate: /^risu-set-/.test(tool),
    })
    if ('error' in address) {
        return { ok: false, error: address.error }
    }
    if (address.kind === 'create') {
        if (kind === 'regex') {
            const problem = regexMergeProblem(null, args)
            if (problem) {
                return { ok: false, error: problem }
            }
        }
        return { ok: true, mode: 'create', binding: 'absent' }
    }
    const stored = list[address.index]
    if (kind === 'regex' && /^risu-set-/.test(tool)) {
        const script = stored as unknown as customscript
        const problem = regexMergeProblem({ in: script.in, flag: script.flag, ableFlag: script.ableFlag }, args)
        if (problem) {
            return { ok: false, error: problem }
        }
    }
    return { ok: true, mode: 'existing', index: address.index, binding: { index: address.index, fingerprint: entryFingerprint(stored) } }
}

/** Finds the entry a lorebook call addresses and runs the merged regex check; the handlers and the planner share it. */
export function locateLore(list: readonly loreBook[], tool: string, args: WriteArgs): EntryLocation {
    return locate(list, loreDisplayName, 'lorebook', tool, args)
}

export function locateRegex(list: readonly customscript[], tool: string, args: WriteArgs): EntryLocation {
    return locate(list, regexDisplayName, 'regex', tool, args)
}

export function locateAsset(list: readonly string[][], tool: string, args: WriteArgs): EntryLocation {
    return locate(list, assetDisplayName, 'asset', tool, args)
}

type Located = Extract<EntryLocation, { ok: true }>

/** Writes a lorebook call into `list`: a new entry with today's defaults, or the given fields over the stored entry. */
export function applyLoreSet(list: loreBook[], where: Located, args: WriteArgs): void {
    if (where.mode === 'create') {
        list.push({
            key: args.keys ? args.keys.join(',') : '',
            content: args.content ?? '',
            comment: args.name ?? '',
            alwaysActive: args.alwaysActive ?? false,
            secondkey: '',
            selective: false,
            insertorder: 100,
            mode: 'normal',
        })
        return
    }
    const entry = list[where.index]
    if (args.content !== undefined) entry.content = args.content
    if (args.keys !== undefined) entry.key = args.keys.join(',')
    if (args.newName !== undefined) entry.comment = args.newName
    if (args.alwaysActive !== undefined) entry.alwaysActive = args.alwaysActive
}

/** Writes a regex call into `list`: a new script with today's defaults, or the given fields over the stored one. */
export function applyRegexSet(list: customscript[], where: Located, args: WriteArgs): void {
    if (where.mode === 'create') {
        list.push({
            comment: args.name ?? '',
            in: args.in ?? '',
            out: args.out ?? '',
            type: args.type ?? 'editdisplay',
            flag: args.flag ?? '',
            ableFlag: args.ableFlag ?? true,
        })
        return
    }
    const script = list[where.index]
    if (args.newName !== undefined) script.comment = args.newName
    if (args.in !== undefined) script.in = args.in
    if (args.out !== undefined) script.out = args.out
    if (args.type !== undefined) script.type = args.type
    if (args.flag !== undefined) script.flag = args.flag
    if (args.ableFlag !== undefined) script.ableFlag = args.ableFlag
}

/** The text a success answer adds when the entry's display name after the write is not the name the call used. */
export function renamedNote(name: string, after: () => string): string {
    let shown: string
    try {
        shown = after()
    } catch {
        return ''
    }
    return shown === name ? '' : ` (it is now named ${JSON.stringify(shown)})`
}

function text(value: unknown): string {
    return typeof value === 'string' ? value : (JSON.stringify(value) ?? '')
}

function fail(error: string): WritePlan {
    return { ok: false, error }
}

type Resolved = {
    kind: 'character' | 'module'
    name: string
    id: string
    /** The identity the binding keeps: chaId or module id; a character without a chaId is bound by reference. */
    target: string | object
    cold: boolean
    /** Entries, for a loaded target. */
    lorebook: readonly loreBook[]
    regex: readonly customscript[]
    assets: readonly string[][]
    firstIsLua: boolean
    lowLevelAccess: boolean
}

function resolveCharacter(args: WriteArgs, subject?: RunSubject): Resolved | string {
    const found: character | groupChat | undefined = getCharacter(args.id, subject)
    if (!found) {
        return characterNotFound(args.id)
    }
    if (found.type === 'group') {
        return GROUP_REFUSAL
    }
    const char = found as character
    return {
        kind: 'character',
        name: text(char.name),
        id: text(char.chaId),
        target: char.chaId || char,
        cold: Boolean(char.coldstorage),
        lorebook: char.globalLore ?? [],
        regex: char.customscript ?? [],
        assets: char.additionalAssets ?? [],
        firstIsLua: char.triggerscript?.[0]?.effect?.[0]?.type === 'triggerlua',
        lowLevelAccess: char.lowLevelAccess === true,
    }
}

function resolveModule(args: WriteArgs): Resolved | string {
    const module: RisuModule | undefined = DBState.db.modules?.find((m) => m.id === args.id)
    if (!module || module.mcp) {
        return moduleNotFound(args.id)
    }
    return {
        kind: 'module',
        name: text(module.name),
        id: module.id,
        target: module.id,
        cold: isModuleStub(module),
        lorebook: module.lorebook ?? [],
        regex: module.regex ?? [],
        assets: [],
        firstIsLua: module.trigger?.[0]?.effect?.[0]?.type === 'triggerlua',
        lowLevelAccess: module.lowLevelAccess === true,
    }
}

/** What a delete shows of the entry that goes away: a one-line note and the stored fields. */
function removedOf(kind: EntryKind, entry: unknown): { note: string, fields: Array<{ field: string, value: string }> } {
    if (kind === 'lorebook') {
        const lore = entry as loreBook
        const keys = typeof lore.key === 'string' && lore.key !== '' ? lore.key.split(',').length : 0
        return {
            note: `content ${text(lore.content).length} chars, keys ${keys}`,
            fields: [{ field: 'content', value: text(lore.content) }, { field: 'keys', value: text(lore.key) }],
        }
    }
    if (kind === 'regex') {
        const script = entry as customscript
        return {
            note: `in ${text(script.in).length} chars, out ${text(script.out).length} chars`,
            fields: [
                { field: 'in', value: text(script.in) }, { field: 'out', value: text(script.out) }, { field: 'type', value: text(script.type) },
                { field: 'flag', value: text(script.flag) }, { field: 'ableFlag', value: text(script.ableFlag) },
            ],
        }
    }
    const asset = entry as string[]
    return {
        note: `path ${text(asset[1]).length} chars`,
        fields: [{ field: 'path', value: text(asset[1]) }, { field: 'ext', value: text(asset[2]) }],
    }
}

/**
 * Plans one call. Null for a tool that is not one of the 13 writes. A refusal carries the `Error` text the
 * handler would give; an accepted call carries the approval parts, the summary and the binding.
 */
export function planRisuaccessWrite(tool: string, args: unknown, subject?: RunSubject): WritePlan | null {
    if (!RISUACCESS_WRITE_TOOLS.has(tool)) {
        return null
    }
    try {
        return plan(tool, args, subject)
    } catch (error) {
        if (error instanceof CharacterMatchError) {
            return fail(`Error: ${error.message}`)
        }
        const reason = error instanceof Error ? error.message : String(error)
        return fail(`Error: the call could not be checked: ${reason}`)
    }
}

function plan(tool: string, args: unknown, subject?: RunSubject): WritePlan {
    const parsed = parseWriteArgs(tool, args)
    if ('error' in parsed) {
        return fail(parsed.error)
    }
    const a = parsed.args
    const resolved = /-module-/.test(tool) ? resolveModule(a) : resolveCharacter(a, subject)
    if (typeof resolved === 'string') {
        return fail(resolved)
    }
    const isLua = /lua-script$/.test(tool)
    if (isLua && !resolved.cold && !resolved.firstIsLua) {
        return fail(resolved.kind === 'module' ? MODULE_LUA_REFUSAL : CHARACTER_LUA_REFUSAL)
    }

    const kind = entryKindOf(tool)
    let entry: ApprovalEntry | null = null
    let entryBinding: EntryBinding = null
    if (kind && !resolved.cold) {
        const where = kind === 'lorebook' ? locateLore(resolved.lorebook, tool, a)
            : kind === 'regex' ? locateRegex(resolved.regex, tool, a)
            : locateAsset(resolved.assets, tool, a)
        if ('error' in where) {
            return fail(where.error)
        }
        entryBinding = where.binding
        if (where.mode === 'create') {
            entry = { kind: 'new', name: a.name ?? '' }
        } else {
            const stored: unknown = kind === 'lorebook' ? resolved.lorebook[where.index]
                : kind === 'regex' ? resolved.regex[where.index]
                : resolved.assets[where.index]
            const display = kind === 'lorebook' ? loreDisplayName(stored as loreBook)
                : kind === 'regex' ? regexDisplayName(stored as customscript)
                : assetDisplayName(stored as string[])
            entry = { kind: 'existing', index: where.index, name: display }
            if (/^risu-delete-/.test(tool)) {
                const removed = removedOf(kind, stored)
                entry.removedNote = removed.note
                entry.removed = removed.fields
            }
        }
    }

    let lowLevel: 'on' | 'off' | 'unknown' | null = null
    let boundLowLevel: boolean | null = null
    if (isLua || (/module-info$/.test(tool) && a.data?.enabled === true)) {
        lowLevel = resolved.cold ? 'unknown' : resolved.lowLevelAccess ? 'on' : 'off'
        boundLowLevel = resolved.cold ? null : resolved.lowLevelAccess
    }

    const approval: ApprovalPlan = {
        tool,
        target: { kind: resolved.kind, name: resolved.name, id: resolved.id },
        args: a,
        entry,
        cold: resolved.cold,
        lowLevelAccess: lowLevel,
    }
    const rendered = renderApproval(approval)
    return {
        ok: true,
        action: rendered.action,
        summary: rendered.summary,
        binding: { tool, target: resolved.target, entry: entryBinding, lowLevelAccess: boundLowLevel, argsJson: JSON.stringify(args) },
        // The approval log's target: the kind and the id only. `binding.target` and `binding.argsJson` hold the whole
        // character object and every argument, so the log never reads them; an empty chaId stays an empty id.
        target: { kind: resolved.kind, id: typeof resolved.id === 'string' ? resolved.id : '' },
    }
}
