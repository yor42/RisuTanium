// Tier B rows, the options row and the kept-registered-tag backstop, as data-driven cases.
// REAL: route.ts, backstop.ts and the fork's own name lookup (`isRegisteredCbsName`). MOCKED: the database and the stores
// the parser module reads when it first builds its registry.
import { writable } from 'svelte/store'
import { describe, expect, test, vi } from 'vitest'
import { DENIED_NAMES, OPTIONS_ROW_ID, TIER_B_ROWS, TIER_B_ROW_IDS, optionsRowHit, tierBHit } from '../route'
import { SYMBOL_NAMES, keptTagHit } from '../backstop'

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

const OPENERS = ['{{', '{#']

describe('T14 Tier B rows', () => {
    test('the row ids are the documented set, in routing order', () => {
        expect(TIER_B_ROWS.map((row) => row.id)).toEqual(['comment', 'opener-chain', 'call', 'denied-name', 'date'])
        expect(TIER_B_ROW_IDS).toEqual(['comment', 'opener-chain', 'call', 'denied-name', 'date', OPTIONS_ROW_ID])
        expect(OPTIONS_ROW_ID).toBe('options')
        expect(DENIED_NAMES).toEqual(['getglobalvar'])
    })

    test('the denied-name row claims a denied name under both openers and normalised spellings only', () => {
        for (const text of ['{{getglobalvar}}', '{#getglobalvar}}', '{{get_global_var}}']) {
            expect(tierBHit(text), text).toBe('denied-name')
        }
        expect(tierBHit('{{getvar::x}}')).toBeNull()
        expect(tierBHit('{{getglobalvarx}}')).toBeNull()
    })

    // Regression reproducers: each case fails when its row is dropped or its matcher narrowed to one opener.
    const HITS: [string, string, string][] = [
        ['comment', '// c}}', 'a OPEN// c}} b'],
        ['opener-chain', '{{user}}}}', 'OPEN{{user}}}}'],
        ['opener-chain', '<user>}}', 'OPEN<user>}}'],
        ['opener-chain', '<CHAR>}}', 'OPEN<CHAR>}}'],
        ['opener-chain', '{#x}}', 'OPEN{#x}}'],
        ['call', 'call::f}}', 'OPENcall::f}}'],
        ['call', ' CALL ::f}}', 'OPEN CALL ::f}}'],
        ['call', '#func f}}x{{/func}}', 'OPEN#func f}}x{{/func}}'],
        ['date', 'date::YYYY}}', 'OPENdate::YYYY}}'],
        ['date', 'time}}', 'OPENtime}}'],
        ['date', ' DATE }}', 'OPEN DATE }}'],
        ['date', 'da te}}', 'OPENda te}}'],
        ['date', 'date_time_format}}', 'OPENdate_time_format}}'],
        ['date', 'datetimeformat::x}}', 'OPENdatetimeformat::x}}'],
        ['date', 'getvar::{{date::X}}}}', 'OPENgetvar::{{date::X}}}}'],
    ]

    test.each(OPENERS)('each row claims its literal under the opener %s', (opener) => {
        for (const [id, , template] of HITS) {
            const text = template.replace('OPEN', opener)
            expect(tierBHit(text), text).toBe(id)
        }
    })

    test('a comment under the second opener is its own row hit', () => {
        expect(tierBHit('{#// c}')).toBe('comment')
        expect(tierBHit('x {{// c}}')).toBe('comment')
    })

    test.each([
        'plain',
        '{{user}}',
        '{{#when 1}}x{{/when}}',
        '{{#each [1,2] as v}}{{slot::v}}{{/each}}',
        '{{getvar::calls}}',
        '{{timeless}}',
        '{{unixtime}}',
        '{{? 1+2}}',
        'a { b } c',
    ])('a template without a literal row construct passes: %s', (text) => {
        expect(tierBHit(text)).toBeNull()
    })

    test('block openers hold the second-opener characters without being a row hit', () => {
        expect(tierBHit('{{#when 1}}{{#each a as b}}x{{/each}}{{/when}}')).toBeNull()
    })
})

describe('T14 options row', () => {
    // Regression reproducer for the entry-depth rule: the hook sees the copy after the dispatcher's increment, so depth
    // 1 is a first-level parse. A test of `> 0` refuses every dispatch.
    test('only a nested depth or a set db, var, functions or tokenizeAccurate refuses', () => {
        expect(optionsRowHit({})).toBe(false)
        expect(optionsRowHit({ callStack: 0 })).toBe(false)
        expect(optionsRowHit({ callStack: 1 })).toBe(false)
        expect(optionsRowHit({ callStack: 2 })).toBe(true)
        expect(optionsRowHit({ callStack: 1, db: h.db as never })).toBe(true)
        expect(optionsRowHit({ callStack: 1, var: {} })).toBe(true)
        expect(optionsRowHit({ callStack: 1, functions: new Map() })).toBe(true)
        expect(optionsRowHit({ callStack: 1, tokenizeAccurate: true })).toBe(true)
        expect(optionsRowHit({ callStack: 1, tokenizeAccurate: false })).toBe(false)
    })
})

describe('T14 kept-tag backstop', () => {
    test('the symbol names are the documented set', () => {
        expect([...SYMBOL_NAMES]).toEqual(['(', ')', '<', '>', ';', '__'])
    })

    // Regression reproducers: each refusal below is a registered construct that survived into the output.
    test.each([
        '{{// c}}',
        '[{{// c}}]',
        '{{? 1+2}}',
        '{{date::YYYY::Infinity}}',
        'y={{date',
        '{{getvar::x}}',
        '{#date::x}',
        '{{#when 1}}',
        '{{#if 1}}',
        '{{#each a as b}}',
        '{{#func f}}',
        '{{#pure}}',
        '{{#puredisplay}}',
        '{{#escape}}',
        '{{#code}}',
        '{{ Get_Var ::x}}',
    ])('refuses %s', (text) => {
        expect(keptTagHit(text)).toBe(true)
    })

    // An opener may start inside a run of braces, so the backstop visits every start position, overlapping included.
    test.each([
        '{{{// c}}',
        'x{{{#// c}}',
        '{{#// c}}',
        '{{{? 1+2}}',
        '{{{getvar::x}}',
    ])('refuses a kept tag after a glued brace: %s', (text) => {
        expect(keptTagHit(text)).toBe(true)
    })

    test.each(SYMBOL_NAMES)('refuses the symbol %s as a whole body, with a close, :: or :', (symbol) => {
        expect(keptTagHit(`{{${symbol}}}`)).toBe(true)
        expect(keptTagHit(`{{${symbol}::a}}`)).toBe(true)
        expect(keptTagHit(`{{${symbol}:a}}`)).toBe(true)
        expect(keptTagHit(`{{${symbol}x}}`)).toBe(false)
    })

    // The display-only registrations are kept by both engines on purpose; refusing them would send every display
    // holding an asset tag to the fork.
    test.each([
        '{{img::x}}',
        '{{asset::x}}',
        '{{inlay::x}}',
        '{{slot::x}}',
        '{{unknownmacro}}',
        'plain text',
        '[no tag]',
        '{{',
        '{',
    ])('passes %s', (text) => {
        expect(keptTagHit(text)).toBe(false)
    })
})
