import { splitCommandLine } from './command'
import {
    BUILTIN_COMMANDS,
    lookupCommand,
    type ArgSourceKind,
    type CommandDescKey,
    type CommandEntry,
    type CommandEnv,
    type CommandSurface,
} from './commandRegistry'
import type { triggerscript } from './triggers'

/** The most rows the list shows. */
export const SLASH_SUGGEST_LIMIT = 8

/**
 * The value lists the argument stage reads, one provider per source kind a
 * command's `ArgSpec.source` names. A provider only reads state that is
 * already resident: typing never starts a load. A kind with no provider lists
 * nothing.
 */
export type SlashSources = Partial<Record<ArgSourceKind, () => readonly string[]>>

export type SlashSuggestItem = {
    /** Unique within one result; the listbox keys on it. */
    key: string
    kind: 'command' | 'trigger' | 'value'
    /** The text a row shows as its name, such as `/trigger` or `/trigger scene`. */
    label: string
    /** The text an accept writes over the result's range. */
    insert: string
    /** The key of the one-line description; a customs description may not be a string, so the row guards it. */
    descKey: CommandDescKey | null
    /** The text of a custom command's description, read only when it is a string; a built-in row has none. */
    desc: string | null
    /** The key of the reason this item cannot run now, or null when it can. */
    reason: CommandDescKey | null
    /** The source this command's argument reads: accepting such a command goes on to list its values. */
    argSource: ArgSourceKind | null
}

/** An active custom command as the list sees it; `description` is its stored description when that is a string. */
export type SlashCustomRow = {
    name: string
    description: string | null
}

type SlashCandidate =
    | { builtin: CommandEntry, custom?: undefined }
    | { custom: SlashCustomRow, builtin?: undefined }

export type SlashSuggestResult = {
    items: SlashSuggestItem[]
    /** The text range `[from, to)` an accept replaces. */
    from: number
    to: number
    stage: 'name' | 'argument'
    /** True once the typed command token is exactly the name of a listed command, as it is in the argument stage. */
    fullName: boolean
}

/** The environment `available` reads on a surface. */
export function commandEnvFor(surface: CommandSurface, busy: boolean = false): CommandEnv {
    return { surface, busy }
}

function reasonOf(entry: CommandEntry, surface: CommandSurface, busy: boolean): CommandDescKey | null {
    return entry.available ? entry.available(commandEnvFor(surface, busy)) : null
}

function argSourceOf(entry: CommandEntry): ArgSourceKind | null {
    for (const arg of entry.args) {
        if (arg.source) return arg.source
    }
    return null
}

function isSpace(char: string | undefined): boolean {
    return char !== undefined && /\s/.test(char)
}

// A caret inside a run of three or more `|` sits in `/multisend`'s own separator, not in a command.
function insidePipeRun(text: string, caret: number): boolean {
    if (text[caret - 1] !== '|' || text[caret] !== '|') return false
    let start = caret - 1
    while (start > 0 && text[start - 1] === '|') start--
    let end = caret
    while (text[end + 1] === '|') end++
    return end - start + 1 >= 3
}

// The line splitter toggles quoting on every `"`, so the parity of the quotes before the caret is its state.
function insideQuotes(text: string, caret: number): boolean {
    let quotes = 0
    for (let i = 0; i < caret; i++) {
        if (text[i] === '"') quotes++
    }
    return quotes % 2 === 1
}

function nameRank(entry: CommandEntry, query: string): number | null {
    const lowered = query.toLowerCase()
    const names = entry.names.map((name) => name.toLowerCase())
    if (names.includes(lowered)) return 0
    const primary = names[0] ?? ''
    if (primary.startsWith(lowered)) return 1
    if (names.slice(1).some((name) => name.startsWith(lowered))) return 2
    if (primary.includes(lowered)) return 3
    return null
}

function customRank(name: string, query: string): number | null {
    const lowered = query.toLowerCase()
    const own = name.toLowerCase()
    if (own === lowered) return 0
    if (own.startsWith(lowered)) return 1
    if (own.includes(lowered)) return 3
    return null
}

function valueRank(value: string, query: string): number | null {
    const lowered = query.toLowerCase()
    const name = value.toLowerCase()
    if (name === lowered) return 0
    if (name.startsWith(lowered)) return 1
    if (name.includes(lowered)) return 2
    return null
}

function rankedBy<T>(entries: readonly T[], rank: (entry: T) => number | null): T[] {
    const kept: { entry: T, rank: number, order: number }[] = []
    entries.forEach((entry, order) => {
        const value = rank(entry)
        if (value !== null) kept.push({ entry, rank: value, order })
    })
    kept.sort((a, b) => a.rank - b.rank || a.order - b.order)
    return kept.map((item) => item.entry)
}

function nameStage(
    text: string,
    surface: CommandSurface,
    from: number,
    to: number,
    sources: SlashSources,
    busy: boolean,
    customs: readonly SlashCustomRow[],
): SlashSuggestResult | null {
    const query = text.slice(from + 1, to)
    const entries = BUILTIN_COMMANDS.filter((entry) => entry.surfaces.includes(surface))
    // Customs are reserved on the utility surface, so only the chat surface lists them. Built-ins come first, so the
    // stable order of `rankedBy` keeps a built-in ahead of a custom of equal rank.
    const offeredCustoms = surface === 'chat' ? customs : []
    const candidates: SlashCandidate[] = [
        ...entries.map((entry): SlashCandidate => ({ builtin: entry })),
        ...offeredCustoms.map((custom): SlashCandidate => ({ custom })),
    ]
    const items: SlashSuggestItem[] = rankedBy(candidates, (candidate) => {
        if (query === '') return 1
        return candidate.builtin ? nameRank(candidate.builtin, query) : customRank(candidate.custom.name, query)
    }).map((candidate): SlashSuggestItem => {
        if (candidate.builtin) {
            const entry = candidate.builtin
            return {
                key: `command:${entry.id}`,
                kind: 'command',
                label: `/${entry.names[0]}`,
                insert: `/${entry.names[0]}`,
                descKey: entry.descKey,
                desc: null,
                reason: reasonOf(entry, surface, busy),
                argSource: argSourceOf(entry),
            }
        }
        const { name, description } = candidate.custom
        return {
            key: `custom:${name}`,
            kind: 'command',
            label: `/${name}`,
            insert: `/${name}`,
            descKey: null,
            desc: description,
            reason: null,
            argSource: null,
        }
    })
    // Manual triggers follow every command that matches; a bare slash lists commands only.
    const triggerEntry = lookupCommand(BUILTIN_COMMANDS, 'trigger', surface, true)
    if (query !== '' && triggerEntry && argSourceOf(triggerEntry) === 'trigger') {
        const names = sources.trigger?.() ?? []
        for (const name of rankedBy(names, (value) => valueRank(value, query))) {
            items.push({
                key: `trigger:${name}`,
                kind: 'trigger',
                label: `/trigger ${name}`,
                insert: `/trigger ${name}`,
                descKey: triggerEntry.descKey,
                desc: null,
                reason: reasonOf(triggerEntry, surface, busy),
                argSource: null,
            })
        }
    }
    const shown = items.slice(0, SLASH_SUGGEST_LIMIT)
    if (shown.length === 0) return null
    const token = text.slice(from + 1, to)
    const loweredToken = token.toLowerCase()
    const fullName = lookupCommand(entries, token, surface, true) !== null || offeredCustoms.some((custom) => custom.name.toLowerCase() === loweredToken)
    return { items: shown, from, to, stage: 'name', fullName }
}

const NAME_KINDS: readonly ArgSourceKind[] = ['persona', 'preset', 'model', 'chat']

/** A name with a space, `|` or `=` goes in inside one quote pair; any other name goes in as it is. */
function quotedName(value: string): string {
    return /[\s|=]/.test(value) ? `"${value}"` : value
}

function argumentStage(
    text: string,
    caret: number,
    surface: CommandSurface,
    entry: CommandEntry,
    segmentEnd: number,
    nameEnd: number,
    sources: SlashSources,
    busy: boolean,
): SlashSuggestResult | null {
    const kind = argSourceOf(entry)
    const provider = kind ? sources[kind] : undefined
    if (!kind || !provider) return null
    let from = nameEnd
    while (from < segmentEnd && isSpace(text[from])) from++
    // Whitespace that trails the segment stays outside the range.
    const to = Math.max(from, text.slice(0, segmentEnd).trimEnd().length)
    const query = text.slice(from, Math.max(from, Math.min(caret, to)))
    // A name is read as the whole argument, so a value that needs it goes in quoted; a name that holds a quote cannot be
    // written back and is left out. A trigger name is one token and goes in as it is.
    const quoting = NAME_KINDS.includes(kind)
    const offered = quoting ? provider().filter((value) => !value.includes('"')) : provider()
    const values = rankedBy(offered, (value) => query === '' ? 1 : valueRank(value, query))
    const reason = reasonOf(entry, surface, busy)
    const items: SlashSuggestItem[] = values.slice(0, SLASH_SUGGEST_LIMIT).map((value) => ({
        key: `value:${value}`,
        kind: 'value' as const,
        label: value,
        insert: quoting ? quotedName(value) : value,
        descKey: null,
        desc: null,
        reason,
        argSource: null,
    }))
    if (items.length === 0) return null
    return { items, from, to, stage: 'argument', fullName: true }
}

/**
 * What the autocomplete offers at `caret` in `text`, or null when it stays closed.
 *
 * The segment is the caret's command of `splitCommandLine`, so a `|||` run and
 * quoted text never open it. On the chat surface a segment opens it only when
 * its trimmed text starts with `/`; on the utility surface the whole draft is
 * the segment and a `|` does not split it. The name stage lists commands (and
 * manual triggers as `/trigger <name>`); once the token is a full command name
 * followed by a space, the argument stage lists the values of that argument's source. `busy` is whether the chat
 * the draft belongs to is writing a reply, which `available` reads.
 */
export function suggest(text: string, caret: number, surface: CommandSurface, sources: SlashSources, busy: boolean = false, customs: readonly SlashCustomRow[] = []): SlashSuggestResult | null {
    if (caret < 0 || caret > text.length) return null
    if (insideQuotes(text, caret) || insidePipeRun(text, caret)) return null
    let start = 0
    let segmentText = text
    if (surface === 'chat') {
        const segments = splitCommandLine(text)
        let found = segments[0]
        for (const segment of segments) {
            if (segment.start <= caret) found = segment
        }
        if (!found || caret > found.start + found.text.length) return null
        start = found.start
        segmentText = found.text
    }
    const segmentEnd = start + segmentText.length
    let slash = start
    while (slash < segmentEnd && isSpace(text[slash])) slash++
    if (text[slash] !== '/') return null
    const nameFrom = slash
    let nameEnd = nameFrom + 1
    while (nameEnd < segmentEnd && !isSpace(text[nameEnd])) nameEnd++
    if (caret <= nameFrom) return null
    if (caret <= nameEnd) return nameStage(text, surface, nameFrom, nameEnd, sources, busy, customs)
    const token = text.slice(nameFrom + 1, nameEnd)
    const entry = lookupCommand(BUILTIN_COMMANDS, token, surface, true)
    if (!entry) return null
    return argumentStage(text, caret, surface, entry, segmentEnd, nameEnd, sources, busy)
}

/** The draft and caret after accepting `item` of `result` in `text`. */
export function acceptItem(text: string, result: SlashSuggestResult, item: SlashSuggestItem): { text: string, caret: number } {
    const before = text.slice(0, result.from)
    const after = text.slice(result.to)
    // A command that takes an argument gets its separating space, so the caret lands where the value starts.
    const wantsSpace = item.kind === 'command'
    if (wantsSpace) {
        const spaced = isSpace(after[0])
        return { text: before + item.insert + (spaced ? '' : ' ') + after, caret: before.length + item.insert.length + 1 }
    }
    return { text: before + item.insert + after, caret: before.length + item.insert.length }
}

/**
 * The names of the manual triggers a character and its loaded modules offer.
 * `moduleTriggers` is read from state that is already resident, so a module
 * that is not loaded contributes nothing and this never starts a load.
 */
export function manualTriggerNames(
    owner: { type?: string, triggerscript?: readonly triggerscript[] } | null | undefined,
    moduleTriggers: () => readonly triggerscript[],
): string[] {
    // `/trigger` does nothing in a group.
    if (!owner || owner.type === 'group') return []
    const names: string[] = []
    for (const trigger of [...(owner.triggerscript ?? []), ...moduleTriggers()]) {
        const name = trigger?.comment
        if (trigger?.type === 'manual' && typeof name === 'string' && name !== '' && !names.includes(name)) {
            names.push(name)
        }
    }
    return names
}
