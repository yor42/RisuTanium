import type { languageEnglish } from "src/lang/en";

/** The screens a command is offered on. Every built-in belongs to the chat surface. */
export type CommandSurface = 'chat' | 'utility'

/** A key of the English language table, so a `descKey` that names no string fails to type-check. */
export type CommandDescKey = keyof typeof languageEnglish

/** The kinds of value list the autocomplete can offer for an argument. */
export type ArgSourceKind = 'trigger' | 'skill' | 'persona' | 'preset' | 'model' | 'chat'

/** One argument of a command: a positional text, or a `name=value` pair. */
export interface ArgSpec {
    name: string
    /** The list the autocomplete offers values from while this argument is being typed. */
    source?: ArgSourceKind
    /** True for a `name=value` argument, false (or absent) for positional text. */
    named?: boolean
    optional?: boolean
}

/** What `available` reads to decide whether a command can run right now. */
export interface CommandEnv {
    surface: CommandSurface
    /** True while the chat the draft belongs to is writing a reply or holds an open composer window. */
    busy?: boolean
}

export interface CommandEntry {
    id: string
    /** Every name the command answers to. Built-in names match case-sensitively. */
    names: readonly string[]
    origin: 'builtin' | 'custom'
    /** True for the commands upstream RisuAI ships: they match with or without the leading slash. */
    upstream: boolean
    surfaces: readonly CommandSurface[]
    /** True when the command can change chat state or the composer draft: the line calls `noteWrite` before it awaits anything. */
    writes: boolean
    /** True when the command writes only for some arguments: it then calls `noteWrite` for those too. */
    writesWhen?: (arg: string) => boolean
    /** True when a trigger-run line must be confirmed before this command acts. */
    triggerAsk: boolean
    /** True when the ask is made when the command's argument says so; absent means every time. */
    askWhen?: (arg: string) => boolean
    /** True when a yes covers one invocation only, so the same line in the same run asks again. */
    askEach?: boolean
    /** True when the argument is a name: one surrounding quote pair is stripped and `=` does not start a named argument. */
    readsName?: boolean
    /** The keys whose `key="value with spaces"` is read as one named argument; every other key parses as upstream does. */
    quotedNamed: readonly string[]
    args: readonly ArgSpec[]
    descKey: CommandDescKey
    /** The key of the reason this command cannot run now, or null when it can. */
    available?: (env: CommandEnv) => CommandDescKey | null
}

function upstreamCommand(
    id: string,
    descKey: CommandDescKey,
    args: readonly ArgSpec[],
    options: { writes?: boolean, quotedNamed?: readonly string[] } = {},
): CommandEntry {
    return {
        id,
        names: [id],
        origin: 'builtin',
        upstream: true,
        surfaces: ['chat'],
        writes: options.writes ?? false,
        triggerAsk: false,
        quotedNamed: options.quotedNamed ?? [],
        args,
        descKey,
    }
}

/** A command of the Utility composer only: it is never matched on the chat surface, so a chat trigger gets unknown for it. */
function utilityCommand(id: string, names: readonly string[], descKey: CommandDescKey, args: readonly ArgSpec[]): CommandEntry {
    return {
        id,
        names,
        origin: 'builtin',
        upstream: false,
        surfaces: ['utility'],
        writes: false,
        triggerAsk: false,
        quotedNamed: [],
        args,
        descKey,
    }
}

/** A command the fork added: it matches only when slashed (R29), so no upstream line changes meaning. */
function shortcutCommand(
    id: string,
    descKey: CommandDescKey,
    args: readonly ArgSpec[],
    options: {
        writes?: boolean
        triggerAsk?: boolean
        askWhen?: (arg: string) => boolean
        askEach?: boolean
        readsName?: boolean
        writesWhen?: (arg: string) => boolean
        available?: (env: CommandEnv) => CommandDescKey | null
    } = {},
): CommandEntry {
    return {
        id,
        names: [id],
        origin: 'builtin',
        upstream: false,
        surfaces: ['chat'],
        writes: options.writes ?? false,
        writesWhen: options.writesWhen,
        triggerAsk: options.triggerAsk ?? false,
        ...(options.askWhen ? { askWhen: options.askWhen } : {}),
        ...(options.askEach ? { askEach: true } : {}),
        ...(options.readsName ? { readsName: true } : {}),
        quotedNamed: [],
        args,
        descKey,
        ...(options.available ? { available: options.available } : {}),
    }
}

/** `/reroll` and `/continue` cannot start while the chat writes a reply. */
function reasonWhenBusy(env: CommandEnv): CommandDescKey | null {
    return env.busy ? 'slashReasonBusy' : null
}

function isRebuild(arg: string): boolean {
    return arg.trim().toLowerCase() === 'rebuild'
}

const TEXT: ArgSpec ={ name: 'text', optional: true }
const KEY: ArgSpec = { name: 'key', named: true }

/**
 * The twenty commands upstream RisuAI ships, in upstream's order. Customs are
 * appended after them, so a built-in always wins a name clash.
 */
export const BUILTIN_COMMANDS: readonly CommandEntry[] = [
    upstreamCommand('input', 'slashDescInput', [TEXT]),
    upstreamCommand('echo', 'slashDescEcho', [TEXT]),
    upstreamCommand('popup', 'slashDescPopup', [TEXT]),
    upstreamCommand('pass', 'slashDescPass', [TEXT]),
    upstreamCommand('buttons', 'slashDescButtons', [{ name: 'labels', named: true }]),
    upstreamCommand('setinput', 'slashDescSetinput', [TEXT], { writes: true }),
    upstreamCommand('speak', 'slashDescSpeak', [TEXT]),
    upstreamCommand('send', 'slashDescSend', [TEXT], { writes: true }),
    upstreamCommand('sendas', 'slashDescSendas', [{ name: 'name', named: true, optional: true }, TEXT], { writes: true, quotedNamed: ['name'] }),
    upstreamCommand('comment', 'slashDescComment', [TEXT], { writes: true }),
    upstreamCommand('cut', 'slashDescCut', [{ name: 'index' }], { writes: true }),
    upstreamCommand('del', 'slashDescDel', [{ name: 'size' }], { writes: true }),
    upstreamCommand('len', 'slashDescLen', [{ name: 'array' }]),
    upstreamCommand('multisend', 'slashDescMultisend', [TEXT], { writes: true }),
    upstreamCommand('setvar', 'slashDescSetvar', [KEY, { name: 'value', optional: true }], { writes: true }),
    upstreamCommand('addvar', 'slashDescAddvar', [KEY, { name: 'value' }], { writes: true }),
    upstreamCommand('getvar', 'slashDescGetvar', [KEY]),
    upstreamCommand('test_lorebook', 'slashDescTestLorebook', [], { writes: true }),
    upstreamCommand('trigger', 'slashDescTrigger', [{ name: 'name', source: 'trigger' }], { writes: true }),
    upstreamCommand('?', 'slashDescHelp', []),
    utilityCommand('skill', ['skill'], 'slashDescSkill', [{ name: 'name', source: 'skill' }, TEXT]),
    utilityCommand('compact', ['compact'], 'slashDescCompact', []),
    utilityCommand('utility_help', ['?'], 'slashDescUtilityHelp', []),
    shortcutCommand('memory', 'slashDescMemory', [{ name: 'rebuild', optional: true }], { writesWhen: isRebuild, triggerAsk: true, askWhen: isRebuild }),
    shortcutCommand('reroll', 'slashDescReroll', [], { triggerAsk: true, available: reasonWhenBusy }),
    shortcutCommand('continue', 'slashDescContinue', [], { triggerAsk: true, available: reasonWhenBusy }),
    shortcutCommand('persona', 'slashDescPersona', [{ name: 'name', source: 'persona' }], { writes: true, triggerAsk: true, readsName: true }),
    shortcutCommand('preset', 'slashDescPreset', [{ name: 'name', source: 'preset' }], { writes: true, triggerAsk: true, readsName: true }),
    shortcutCommand('model', 'slashDescModel', [{ name: 'name', source: 'model' }], { writes: true, triggerAsk: true, readsName: true }),
    shortcutCommand('new', 'slashDescNew', [], { writes: true, triggerAsk: true, askEach: true }),
    shortcutCommand('chat', 'slashDescChat', [{ name: 'name', source: 'chat' }], { writes: true, triggerAsk: true, readsName: true }),
]

/**
 * The entry a command name resolves to on a surface, or null.
 *
 * The first entry in `entries` whose names include `name` and whose surfaces
 * include `surface` wins. An upstream entry matches with or without the
 * leading slash; any other entry matches only when the segment was slashed,
 * so a name added later never changes what an existing slashless line does.
 */
export function lookupCommand(
    entries: readonly CommandEntry[],
    name: string | undefined,
    surface: CommandSurface,
    slashed: boolean,
): CommandEntry | null {
    if(name === undefined){
        return null
    }
    for(const entry of entries){
        if(!entry.surfaces.includes(surface) || !entry.names.includes(name)){
            continue
        }
        if(!entry.upstream && !slashed){
            continue
        }
        return entry
    }
    return null
}

/**
 * The arguments of a command's raw argument text: split on spaces, empty tokens dropped. A token that starts with
 * `"` runs to the next `"` (spaces inside it kept) and loses its quotes; an unclosed quote runs to the end of the text.
 * Pure and free of UI imports so every command surface cuts arguments the same way.
 */
export function cutSlashArgs(raw: string): string[] {
    const tokens: string[] = []
    let rest = raw
    for(let cut = cutFirstSlashArg(rest); cut !== null; cut = cutFirstSlashArg(rest)){
        if(cut.token !== ''){
            tokens.push(cut.token)
        }
        rest = cut.rest
    }
    return tokens
}

/**
 * The first argument of `raw` and the text after it, or null when only spaces remain. The token is cut as
 * `cutSlashArgs` cuts it; `rest` keeps whatever follows, spaces included, so a command can take the remainder as text.
 */
export function cutFirstSlashArg(raw: string): { token: string, rest: string } | null {
    let at = 0
    while(raw[at] === ' '){
        at++
    }
    if(at >= raw.length){
        return null
    }
    if(raw[at] === '"'){
        const close = raw.indexOf('"', at + 1)
        const end = close === -1 ? raw.length : close
        return { token: raw.slice(at + 1, end), rest: raw.slice(end + 1) }
    }
    const space = raw.indexOf(' ', at)
    const end = space === -1 ? raw.length : space
    return { token: raw.slice(at, end), rest: raw.slice(end) }
}

/**
 * The segments of a command line, each with the offset of its untrimmed text
 * in `text`. A `"` toggles protection of the `|` after it; an unquoted run of
 * one or two `|` separates commands, and two leave an empty command between
 * them; an unquoted run of three or more stays in the command's text
 * (`/multisend` splits its segments on it). Pure, so the custom command model
 * cuts a stored expansion exactly as a typed line is cut.
 */
export function splitCommandLine(text:string):{ text: string, start: number }[] {
    const segments:{ text: string, start: number }[] = []
    let lastIndex = 0
    let quoteDepth = false
    for(let i = 0; i<text.length; i++){
        const char = text[i]
        if(char === '"'){
            quoteDepth = !quoteDepth
        }
        else if(char === '|' && quoteDepth === false){
            let run = 1
            while(text[i + run] === '|'){
                run++
            }
            if(run >= 3){
                i += run - 1
                continue
            }
            segments.push({ text: text.slice(lastIndex, i), start: lastIndex })
            lastIndex = i+1
        }
    }
    segments.push({ text: text.slice(lastIndex), start: lastIndex })
    return segments
}

/** `lookupCommand` over the built-in commands. */
export function findCommand(name: string | undefined, surface: CommandSurface, slashed: boolean): CommandEntry | null {
    return lookupCommand(BUILTIN_COMMANDS, name, surface, slashed)
}

/**
 * The entry of a custom command, for the write note and the trigger ask only. It is never part of `BUILTIN_COMMANDS`, so
 * a built-in name always resolves before a custom one.
 */
export function customCommandEntry(name: string): CommandEntry {
    return {
        id: `custom:${name}`,
        names: [name],
        origin: 'custom',
        upstream: false,
        surfaces: ['chat'],
        writes: true,
        triggerAsk: true,
        quotedNamed: [],
        args: [TEXT],
        descKey: 'slashDescCustom',
    }
}
