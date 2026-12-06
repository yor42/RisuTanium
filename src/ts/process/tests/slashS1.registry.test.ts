/**
 * The command registry (`../commandRegistry`): the twenty upstream built-ins and the lookup rule.
 *
 * T1.5 (registry half) pins which built-ins write; T1.10 pins the slash rule with a fixture entry,
 * since no non-upstream entry ships yet. Both are new-code rows with no base to fail on except the
 * missing module.
 */

import { describe, expect, test } from 'vitest'
import { BUILTIN_COMMANDS, findCommand, lookupCommand, type CommandEntry } from '../commandRegistry'
import { languageEnglish } from 'src/lang/en'

const UPSTREAM_NAMES = [
    'input', 'echo', 'popup', 'pass', 'buttons', 'setinput', 'speak', 'send', 'sendas', 'comment',
    'cut', 'del', 'len', 'multisend', 'setvar', 'addvar', 'getvar', 'test_lorebook', 'trigger', '?',
]

function fixtureEntry(id: string, over: Partial<CommandEntry> = {}): CommandEntry {
    return {
        id,
        names: [id],
        origin: 'custom',
        upstream: false,
        surfaces: ['chat'],
        writes: false,
        triggerAsk: false,
        quotedNamed: [],
        args: [],
        descKey: 'slashDescPass',
        ...over,
    }
}

describe('built-in registry', () => {
    test('guard: the twenty upstream commands, in upstream order, all upstream, chat-only and never asking', () => {
        const upstream = BUILTIN_COMMANDS.filter((entry) => entry.upstream)
        expect(upstream.map((entry) => entry.id)).toEqual(UPSTREAM_NAMES)
        // The Utility-only commands follow the twenty, so upstream's order and every chat lookup stay as they were.
        expect(BUILTIN_COMMANDS.slice(0, UPSTREAM_NAMES.length)).toEqual(upstream)
        for (const entry of upstream) {
            expect(entry.names).toEqual([entry.id])
            expect(entry.origin).toBe('builtin')
            expect(entry.upstream).toBe(true)
            expect(entry.surfaces).toEqual(['chat'])
            expect(entry.triggerAsk).toBe(false)
        }
    })

    test('T1.5 writes is true for exactly the ten writing commands of today and /setinput', () => {
        expect(BUILTIN_COMMANDS.filter((entry) => entry.writes && entry.upstream).map((entry) => entry.id).sort()).toEqual(
            ['addvar', 'comment', 'cut', 'del', 'multisend', 'send', 'sendas', 'setinput', 'setvar', 'test_lorebook', 'trigger'].sort(),
        )
    })

    test('guard: only /sendas reads quoted named values, and only for name', () => {
        expect(BUILTIN_COMMANDS.filter((entry) => entry.quotedNamed.length > 0).map((entry) => [entry.id, entry.quotedNamed])).toEqual([['sendas', ['name']]])
    })

    test('every command has a plain English description', () => {
        for (const entry of BUILTIN_COMMANDS) {
            const text = languageEnglish[entry.descKey]
            expect(typeof text).toBe('string')
            expect((text as string).length).toBeGreaterThan(0)
        }
    })
})

describe('lookup and the slash rule (T1.10)', () => {
    test('guard: the twenty match with or without the slash, case-sensitively', () => {
        for (const name of UPSTREAM_NAMES) {
            expect(findCommand(name, 'chat', false)?.id).toBe(name)
            expect(findCommand(name, 'chat', true)?.id).toBe(name)
        }
        expect(findCommand('Send', 'chat', true)).toBeNull()
        expect(findCommand('foo', 'chat', true)).toBeNull()
        expect(findCommand(undefined, 'chat', true)).toBeNull()
    })

    test('T1.10 a non-upstream entry matches only when slashed', () => {
        const entries = [...BUILTIN_COMMANDS, fixtureEntry('ooc')]
        expect(lookupCommand(entries, 'ooc', 'chat', false)).toBeNull()
        expect(lookupCommand(entries, 'ooc', 'chat', true)?.id).toBe('ooc')
    })

    test('T1.10 an upstream fixture entry matches slashless', () => {
        const entries = [fixtureEntry('relay', { upstream: true })]
        expect(lookupCommand(entries, 'relay', 'chat', false)?.id).toBe('relay')
    })

    test('T1.10 a built-in listed first wins a name clash, and an entry off the surface never matches', () => {
        const clash = fixtureEntry('send-custom', { names: ['send'] })
        expect(lookupCommand([...BUILTIN_COMMANDS, clash], 'send', 'chat', true)?.id).toBe('send')
        expect(lookupCommand([fixtureEntry('u', { surfaces: ['utility'] })], 'u', 'chat', true)).toBeNull()
        expect(lookupCommand([fixtureEntry('u', { surfaces: ['utility'] })], 'u', 'utility', true)?.id).toBe('u')
    })
})
