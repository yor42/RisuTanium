/**
 * T-AT1 (a hit offset starts at the hit), T-TYPE1 (`partText` takes only an admitted source) and the fixed-order
 * composition of every part.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({
    vaultKnownPlaintexts: () => [],
}))

import { takeWithinBytes } from '../appDataPage'
import { entryCount, isTextPart, partText, searchOffsets } from '../appDataText'
import { CONNECTION_KEY, admittedSourceOf, makeCharacter, makeChat } from './fixtures'

const DOTTED = 'İ'

function loreEntry(content: string) {
    return { key: 'k1, k2', secondkey: 's', insertorder: 1, comment: 'c', content, mode: 'normal' as const, alwaysActive: true, selective: false }
}

describe('partText composition', () => {
    test('info is label: value lines in fixed order, arrays joined with a comma', async () => {
        const owner = makeCharacter({ name: 'Ann', chaId: 'cha-ann', desc: 'D', tags: ['a', 'b'] })
        const text = partText(await admittedSourceOf(owner, 'info'), 'info')
        const labels = text.split('\n').map((line) => line.split(':')[0])
        expect(labels).toEqual(['name', 'chaId', 'desc', 'personality', 'scenario', 'firstMessage', 'exampleMessage', 'systemPrompt', 'postHistoryInstructions', 'replaceGlobalNote', 'tags', 'creator', 'characterVersion'])
        expect(text).toContain('tags: a, b')
    })

    test('lore, regex, greetings, scripts, creator notes, background and chat compose their own fields only', async () => {
        const owner = makeCharacter({
            globalLore: [loreEntry('body')],
            customscript: [{ comment: 'rc', in: 'a', out: 'b', type: 'editinput', flag: 'g' }],
            alternateGreetings: ['hi', 'yo'],
            triggerscript: [{ comment: 'row', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'x=1' }] }] as never,
            creatorNotes: 'cn',
            backgroundHTML: '<b>',
            chats: [makeChat(['one', 'two'])],
        })
        const read = async (part: Parameters<typeof admittedSourceOf>[1]) => admittedSourceOf(owner, part)
        expect(partText(await read('lorebook'), 'lorebook', 0)).toBe('comment: c\nkey: k1, k2\nsecondkey: s\nmode: normal\nalwaysActive: true\ncontent: body')
        expect(partText(await read('regex'), 'regex', 0)).toBe('comment: rc\ntype: editinput\nin: a\nout: b\nflag: g')
        expect(partText(await read('greetings'), 'greetings', 1)).toBe('yo')
        expect(partText(await read('scripts'), 'scripts', 0)).toContain('effect: {"type":"triggerlua","code":"x=1"}')
        expect(partText(await read('creator_notes'), 'creator_notes')).toBe('cn')
        expect(partText(await read('background'), 'background')).toBe('backgroundHTML: <b>\nbackgroundCSS: ')
        const chat = await read('chat')
        expect(partText(chat, 'chat', 1)).toBe('two')
        expect(entryCount(chat, 'chat')).toBe(2)
        expect(partText(chat, 'chat', 5)).toBe('')
        expect(entryCount(await read('lorebook'), 'lorebook')).toBe(1)
        expect(entryCount(await read('info'), 'info')).toBeNull()
        expect(isTextPart('info') && !isTextPart('lorebook')).toBe(true)
    })

    test('T24 an unnamed character regex row carries the name the propose tool checks; named rows and module and preset reads are unchanged', async () => {
        const { regexReadName } = await import('src/ts/iris/irisReadNames')
        const row = { comment: '', in: 'a+', out: 'b', type: 'editinput', flag: 'g' }
        const owner = makeCharacter({ customscript: [row, { comment: 'rc', in: 'a', out: 'b', type: 'editinput', flag: 'g' }] })
        const source = await admittedSourceOf(owner, 'regex')
        const unnamed = partText(source, 'regex', 0)
        expect(regexReadName(row)).toMatch(/^Unnamed /)
        expect(unnamed).toBe(`name: ${regexReadName(row)}\ncomment: \ntype: editinput\nin: a+\nout: b\nflag: g`)
        expect(partText(source, 'regex', 1)).toBe('comment: rc\ntype: editinput\nin: a\nout: b\nflag: g')
        const rawRow = { comment: '', in: 'x', out: 'y', type: 'editinput', flag: '' }
        const asModule = { kind: 'module', module: { regex: [rawRow] }, redact: (text: string) => text }
        const asPreset = { kind: 'preset', preset: { regex: [rawRow] }, redact: (text: string) => text }
        for (const fake of [asModule, asPreset]) {
            expect(partText(fake as never, 'regex', 0)).toBe('comment: \ntype: editinput\nin: x\nout: y\nflag: ')
        }
    })

    test('T-TYPE1 a raw character is not an admitted source', () => {
        // @ts-expect-error a character carries no admission brand
        expect(() => partText(makeCharacter(), 'info')).toThrow()
    })
})

describe('searchOffsets and partText agree on positions', () => {
    test('T-AT1 an offset found in the redacted text starts at the hit, after a key and a code point whose fold is longer', async () => {
        const owner = makeCharacter({
            desc: `key ${CONNECTION_KEY} here`,
            scenario: `${DOTTED}${DOTTED}${DOTTED}Needle`,
            globalLore: [loreEntry('x'), loreEntry('y'), loreEntry('z'), loreEntry(`${DOTTED}${DOTTED}${DOTTED}Needle`)],
        })
        const info = await admittedSourceOf(owner, 'info')
        const text = partText(info, 'info')
        const [at] = searchOffsets(text, 'needle')
        expect(Array.from(text).slice(at, at + 6).join('')).toBe('Needle')
        expect(takeWithinBytes(text, at, 6).text).toBe('Needle')

        const lore = partText(await admittedSourceOf(owner, 'lorebook'), 'lorebook', 3)
        const [loreAt] = searchOffsets(lore, 'NEEDLE')
        expect(Array.from(lore).slice(loreAt, loreAt + 6).join('')).toBe('Needle')
    })

    test('matches do not overlap and the limit applies; an empty query matches nothing', () => {
        expect(searchOffsets('aaaa', 'aa')).toEqual([0, 2])
        expect(searchOffsets('abab', 'b', 1)).toEqual([1])
        expect(searchOffsets('abc', '')).toEqual([])
    })

    test('offsets count code points, so an emoji before the hit is one position', () => {
        expect(searchOffsets('\u{1F600}x', 'x')).toEqual([1])
    })
})
