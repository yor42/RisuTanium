import type { languageEnglish } from "src/lang/en";

/** The screens a command is offered on. Every built-in belongs to the chat surface. */
export type CommandSurface = 'chat' | 'utility'

/** A key of the English language table, so a `descKey` that names no string fails to type-check. */
export type CommandDescKey = keyof typeof languageEnglish

/** The kinds of value list the autocomplete can offer for an argument. */
export type ArgSourceKind = 'trigger'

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
    /** True when a trigger-run line must be confirmed before this command acts. */
    triggerAsk: boolean
    askEach?: boolean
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

const TEXT: ArgSpec = { name: 'text', optional: true }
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

/** `lookupCommand` over the built-in commands. */
export function findCommand(name: string | undefined, surface: CommandSurface, slashed: boolean): CommandEntry | null {
    return lookupCommand(BUILTIN_COMMANDS, name, surface, slashed)
}
