// Data guards: the hand-kept tables of the engine path must follow the registry and the block matcher they mirror, so a
// registration or block added later fails here instead of silently falling outside the backstop.
// REAL: the parser's name lookup and the source text of cbs.ts, parser.svelte.ts, backstop.ts and route.ts.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writable } from 'svelte/store'
import { describe, expect, test, vi } from 'vitest'
import { CBS_BLOCK_NAMES, isRegisteredCbsName } from '../../parser.svelte'
import { SYMBOL_NAMES } from '../backstop'
import { CACHEABLE_KINDS } from '../refusal'

const h = vi.hoisted(() => ({
    db: {
        username: 'Alice',
        characters: [{ name: 'Chara', chatPage: 0, chats: [{ message: [], scriptstate: {} }], defaultVariables: '' }],
        globalChatVariables: {},
        templateDefaultVariables: '',
    },
}))

vi.mock(import('../../../storage/database.svelte'), () => ({
    appVer: '1234.5.67',
    getCurrentCharacter: () => h.db.characters[0],
    getCurrentChat: () => h.db.characters[0].chats[0],
    getDatabase: () => h.db,
}) as unknown as typeof import('../../../storage/database.svelte'))

vi.mock(import('../../../globalApi.svelte'), () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: () => Promise.resolve(''),
    readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../../stores.svelte'), () => ({
    DBState: { db: h.db },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
}) as unknown as typeof import('../../../stores.svelte'))

const TS = join(__dirname, '../../..')
const read = (...parts: string[]) => readFileSync(join(TS, ...parts), 'utf8')

const CBS = read('cbs.ts')
const PARSER = read('parser', 'parser.svelte.ts')

const normalize = (name: string) => name.toLocaleLowerCase().replace(/[\s_-]/g, '')

// Every name and alias a registration declares, as written in cbs.ts.
function registeredLiterals(): string[] {
    const names = [...CBS.matchAll(/^ {8}name: '((?:[^'\\]|\\.)*)'/gm)].map((m) => m[1])
    const aliases = [...CBS.matchAll(/^ {8}alias: \[([^\]]*)\]/gm)].flatMap((m) => [...m[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((a) => a[1]))
    return [...names, ...aliases]
}

describe('T31 the registry the backstop mirrors', () => {
    test('cbs.ts holds 179 registrations; a changed count needs a review of the tables below', () => {
        expect(CBS.match(/registerFunction\(\{/g)).toHaveLength(179)
    })

    test('the block names are exactly the openers the block matcher accepts', () => {
        const matcher = PARSER.slice(PARSER.indexOf('function blockStartMatcher'), PARSER.indexOf('function trimLines'))
        const accepted = new Set([...matcher.matchAll(/p1(?:\.startsWith\(|\s===\s)'(#[a-z_]+)/g)].map((m) => m[1]))
        expect(accepted.size).toBeGreaterThan(5)
        for (const name of accepted) {
            expect(CBS_BLOCK_NAMES.some((block) => name.startsWith(block)), name).toBe(true)
        }
        for (const block of CBS_BLOCK_NAMES) {
            expect(accepted.has(block), block).toBe(true)
        }
    })

    test('every registered name the letter-and-digit tokeniser cannot see is a symbol name or a rule of its own', () => {
        const handledByRule = new Set(['//', '?'])
        const invisible = registeredLiterals().filter((literal) => isRegisteredCbsName(literal)
            && !handledByRule.has(literal) && !/^[\p{L}\p{N}]+$/u.test(normalize(literal)))
        expect(invisible.length).toBeGreaterThan(0)
        for (const literal of invisible) {
            expect([...SYMBOL_NAMES] as string[], literal).toContain(literal)
        }
        for (const symbol of SYMBOL_NAMES) {
            expect(registeredLiterals(), symbol).toContain(symbol)
        }
    })

    test('the fork lookup knows the registered names and not the display-only ones', () => {
        for (const name of ['user', 'char', 'getvar', 'date', 'time', 'datetimeformat', 'unicodedecode', 'tempvar', 'range']) {
            expect(isRegisteredCbsName(normalize(name)), name).toBe(true)
        }
        for (const name of ['img', 'asset', 'inlay', 'slot', 'emotion', 'unknownmacro']) {
            expect(isRegisteredCbsName(normalize(name)), name).toBe(false)
        }
    })

    test('the backstop and the routing rows read the name set from the fork lookup only, never a captured list', () => {
        const backstop = read('parser', 'rcbs', 'backstop.ts')
        const route = read('parser', 'rcbs', 'route.ts')
        expect(backstop).toContain('isRegisteredCbsName')
        for (const source of [backstop, route]) {
            expect(source).not.toMatch(/registerCBS|registerFunction|matcherMap/)
        }
    })
})

describe('T31 the cached kinds', () => {
    test('the negative cache stores exactly four kinds and never a no-chat refusal', () => {
        expect([...CACHEABLE_KINDS].sort()).toEqual(['engine', 'kept-tag', 'unsupported', 'write-not-allowed'])
        expect(CACHEABLE_KINDS.has('no-chat')).toBe(false)
    })
})
