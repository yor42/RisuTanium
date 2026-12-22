/**
 * `selectedCharacterMismatch` decides whether a single-character write targets
 * the character the page has selected: two ids that are both present must be
 * the same id (text and numbers compared by their text form), and a missing id
 * on either side leaves nothing to compare.
 *
 * `databaseWriteProblem` refuses a `pluginV2` write that the save codec would
 * refuse, whatever other keys the write carries.
 *
 * Title labels: (R) marks a case that fails against a check that never refuses;
 * (G) marks a case that passes with or without the check.
 */
import { describe, test, expect } from 'vitest'
import { databaseWriteProblem, selectedCharacterMismatch, characterListProblem, singleCharacterProblem, replacementChatsProblem } from '../characterWriteCheck'
import { normalizeCharacter } from '../../storage/store2/codec/split'
import { CodecInputError } from '../../storage/store2/codec/types'
import { stubFromEntry } from '../../storage/store2/codec/stub'

describe('selectedCharacterMismatch', () => {
    test('(R) two present ids that differ are a mismatch with a message', () => {
        const problem = selectedCharacterMismatch({ chaId: 'a' }, { chaId: 'b' })
        expect(typeof problem).toBe('string')
        expect(problem).toMatch(/not the selected character/i)
        expect(problem).toMatch(/nothing was written/i)
    })

    test('(R) a number and a different text id are a mismatch', () => {
        expect(selectedCharacterMismatch({ chaId: 8 }, { chaId: '7' })).not.toBeNull()
    })

    test('(G) the same id is accepted', () => {
        expect(selectedCharacterMismatch({ chaId: 'a' }, { chaId: 'a' })).toBeNull()
    })

    test('(G) a number and the same id as text are the same id', () => {
        expect(selectedCharacterMismatch({ chaId: 7 }, { chaId: '7' })).toBeNull()
        expect(selectedCharacterMismatch({ chaId: '7' }, { chaId: 7 })).toBeNull()
    })

    test.each([
        ['undefined', undefined],
        ['null', null],
        ['an empty string', ''],
        ['zero', 0],
    ])('(G) an incoming id that is %s has nothing to compare', (_label, missing) => {
        expect(selectedCharacterMismatch({ chaId: missing }, { chaId: 'b' })).toBeNull()
    })

    test.each([
        ['undefined', undefined],
        ['null', null],
        ['an empty string', ''],
    ])('(G) a replaced id that is %s has nothing to compare', (_label, missing) => {
        expect(selectedCharacterMismatch({ chaId: 'a' }, { chaId: missing })).toBeNull()
    })

    test('(G) a replaced value that is not a character has nothing to compare', () => {
        expect(selectedCharacterMismatch({ chaId: 'a' }, undefined)).toBeNull()
        expect(selectedCharacterMismatch({ chaId: 'a' }, 5)).toBeNull()
    })

    test('(G) an incoming value that is not a character has nothing to compare', () => {
        expect(selectedCharacterMismatch(5, { chaId: 'b' })).toBeNull()
    })

    test('(R) the same unusable id held by the slot is accepted, another unusable id is a mismatch', () => {
        expect(selectedCharacterMismatch({ chaId: 'config' }, { chaId: 'config' })).toBeNull()
        expect(selectedCharacterMismatch({ chaId: 'preset' }, { chaId: 'config' })).not.toBeNull()
    })
})

describe('databaseWriteProblem and pluginV2', () => {
    const live = { characters: [] as unknown[] }

    test.each<[string, unknown]>([
        ['an object', {}],
        ['a string', 'x'],
        ['a list with a number entry', [1]],
        ['a list with a Date entry', [new Date(0)]],
        ['a list with a bigint entry', [1n]],
        ['a list with a null entry', [null]],
        ['a list with a list entry', [[]]],
    ])('(R) a pluginV2 that is %s is refused with a reason naming pluginV2', (_label, pluginV2) => {
        expect(databaseWriteProblem(live, { pluginV2 })).toEqual(expect.stringMatching(/pluginV2/))
    })

    test('(R) a cyclic pluginV2 entry is refused', () => {
        const entry: Record<string, unknown> = { name: 'p' }
        entry.self = entry
        expect(databaseWriteProblem(live, { pluginV2: [entry] })).toEqual(expect.stringMatching(/pluginV2/))
    })

    test('(R) a pluginV2 that is not a list is refused when characters and modules ride along', () => {
        expect(databaseWriteProblem(live, { characters: [], modules: [], pluginV2: {} })).toEqual(expect.stringMatching(/pluginV2/))
    })

    test('(R) a pluginV2 that is not a list is refused beside a modules list', () => {
        expect(databaseWriteProblem(live, { modules: [], pluginV2: {} })).toEqual(expect.stringMatching(/pluginV2/))
    })

    test('(G) a modules value that is not a list is still refused whatever pluginV2 holds', () => {
        expect(databaseWriteProblem(live, { modules: {}, pluginV2: [] })).toBe('modules must be a list.')
    })

    test.each<[string, Record<string, unknown>]>([
        ['undefined', { pluginV2: undefined }],
        ['null', { pluginV2: null }],
        ['an empty list', { pluginV2: [] }],
        ['a list of plugin objects', { pluginV2: [{ name: 'p', script: '' }] }],
        ['a sparse list', { pluginV2: [, { name: 'p' }] }],
        ['a modules list beside a valid list', { modules: [], pluginV2: [{ name: 'p' }] }],
        ['no pluginV2 key', { modules: [] }],
    ])('(G) %s is accepted, as the save codec accepts it', (_label, write) => {
        expect(databaseWriteProblem(live, write)).toBeNull()
    })
})

/** A chat shaped like `createChat` output. */
function goodChat(): Record<string, unknown> {
    return { id: 'c1', name: 'chat', note: '', localLore: [], message: [{ role: 'user', data: 'hi', time: 1 }] }
}

function charWith(extra: Record<string, unknown>): Record<string, unknown> {
    return { chaId: 'a', name: 'A', type: 'character', ...extra }
}

const sparse = <T>(...items: T[]): T[] => {
    const list: T[] = []
    list[items.length + 1] = items[0]
    return list
}

/** Shapes the save codec refuses on a non-stub character; each is a character the plugin write checks must refuse. */
const MALFORMED_CHARACTERS: Array<[string, () => Record<string, unknown>]> = [
    ['chats that is an object', () => charWith({ chats: {} })],
    ['chats that is a string', () => charWith({ chats: 'x' })],
    ['chats that is a function', () => charWith({ chats: () => [] })],
    ['a chat slot that is a number', () => charWith({ chats: [goodChat(), 5] })],
    ['a chat slot that is null', () => charWith({ chats: [goodChat(), null] })],
    ['a chat slot that is a list', () => charWith({ chats: [[]] })],
    ['a chat slot that is a hole', () => charWith({ chats: sparse(goodChat()) })],
    ['message that is an object', () => charWith({ chats: [{ ...goodChat(), message: {} }] })],
    ['message that is a string', () => charWith({ chats: [{ ...goodChat(), message: 'x' }] })],
    ['message that is a function', () => charWith({ chats: [{ ...goodChat(), message: () => [] }] })],
    ['a message slot that is a string', () => charWith({ chats: [{ ...goodChat(), message: ['x'] }] })],
    ['a message slot that is null', () => charWith({ chats: [{ ...goodChat(), message: [null] }] })],
    ['a message slot that is a hole', () => charWith({ chats: [{ ...goodChat(), message: sparse({ role: 'user', data: 'x', time: 1 }) }] })],
]

/** Shapes the save codec accepts: absent, null or empty lists. */
const WELL_FORMED_CHARACTERS: Array<[string, () => Record<string, unknown>]> = [
    ['chats absent', () => charWith({})],
    ['chats null', () => charWith({ chats: null })],
    ['chats empty', () => charWith({ chats: [] })],
    ['message absent', () => charWith({ chats: [{ id: 'c1', name: 'x' }] })],
    ['message null', () => charWith({ chats: [{ id: 'c1', message: null }] })],
    ['message empty', () => charWith({ chats: [{ id: 'c1', message: [] }] })],
    ['a full chat', () => charWith({ chats: [goodChat()] })],
]

describe('chats and message shapes (SA1, SA2)', () => {
    const live = { characters: [] as unknown[] }

    test.each(MALFORMED_CHARACTERS)('(R) characterListProblem refuses %s, with a usable id', (_label, make) => {
        const problem = characterListProblem([], [make()])
        expect(problem).toEqual(expect.stringMatching(/characters\[0\]\.chats/))
    })

    test.each(MALFORMED_CHARACTERS)('(R) characterListProblem refuses %s, with a missing id', (_label, make) => {
        expect(characterListProblem([], [{ ...make(), chaId: undefined }])).not.toBeNull()
    })

    test.each(MALFORMED_CHARACTERS)('(R) singleCharacterProblem refuses %s, with a usable id', (_label, make) => {
        expect(singleCharacterProblem(make(), { chaId: 'a' })).toEqual(expect.stringMatching(/\.chats/))
    })

    test.each(MALFORMED_CHARACTERS)('(R) singleCharacterProblem refuses %s, with an unusable id the slot holds', (_label, make) => {
        expect(singleCharacterProblem({ ...make(), chaId: 'config' }, { chaId: 'config' })).not.toBeNull()
    })

    test.each(MALFORMED_CHARACTERS)('(R) databaseWriteProblem refuses %s', (_label, make) => {
        expect(databaseWriteProblem(live, { characters: [make()] })).not.toBeNull()
    })

    test('(R) the reason names the index path and never the content', () => {
        const problem = characterListProblem([], [charWith({}), charWith({ chats: [{ ...goodChat(), message: [{ data: 'ok' }, 'secret-text'] }] })])
        expect(problem).toBe('characters[1].chats[0].message[1] must be a message object.')
        expect(String(problem)).not.toMatch(/secret-text/)
    })

    test.each(WELL_FORMED_CHARACTERS)('(G) %s is accepted by both checks', (_label, make) => {
        expect(characterListProblem([], [make()])).toBeNull()
        expect(singleCharacterProblem(make(), { chaId: 'a' })).toBeNull()
    })

    test.each(MALFORMED_CHARACTERS.filter(([label]) => !/function/.test(label)))('(G) the save codec refuses %s as well', (_label, make) => {
        expect(() => normalizeCharacter(make() as never, 0)).toThrow(CodecInputError)
    })

    test.each(WELL_FORMED_CHARACTERS)('(G) the save codec accepts %s', (_label, make) => {
        expect(() => normalizeCharacter(make() as never, 0)).not.toThrow()
    })

    test('(R) a function-valued chats or message is read by the codec as absent, and the write check refuses it anyway', () => {
        expect(() => normalizeCharacter(charWith({ chats: () => [] }) as never, 0)).not.toThrow()
        expect(() => normalizeCharacter(charWith({ chats: [{ ...goodChat(), message: () => [] }] }) as never, 0)).not.toThrow()
        expect(singleCharacterProblem(charWith({ chats: () => [] }), { chaId: 'a' })).not.toBeNull()
    })

    test('(G) a stub built from a shard entry passes both checks', () => {
        const stub = stubFromEntry({ u: 'unit', type: 'character', name: 'A', chaId: 'a', creatorNotes: '', chats: [{}] } as never)
        expect(characterListProblem([], [stub])).toBeNull()
        expect(singleCharacterProblem(stub, stub)).toBeNull()
    })
})

// N4 (MC-15264): a refused chats shape is accepted only one-for-one against holders of the same id that are already broken.
describe('a character with a refused chats shape is accepted only where the page holds that id broken (N4)', () => {
    const broken = (chaId: unknown) => charWith({ chaId, chats: {} })
    const good = (chaId: unknown) => charWith({ chaId, chats: [] })
    const live = () => [broken('a'), good('b')]

    test('(R) N4-R1 the page round trip of a list that holds the broken character is accepted', () => {
        expect(characterListProblem(live(), [broken('a'), good('b')])).toBeNull()
        expect(databaseWriteProblem({ characters: live() }, { characters: [broken('a'), good('b')] })).toBeNull()
    })

    test('(R) the same id as text or number is the same holder', () => {
        expect(characterListProblem([broken(7)], [broken('7')])).toBeNull()
    })

    test('(R) two broken holders of one id on the page keep both accepted', () => {
        expect(characterListProblem([broken('a'), broken('a')], [broken('a'), broken('a')])).toBeNull()
    })

    test('(R) a single-character write over the broken holder of the same id is accepted', () => {
        expect(singleCharacterProblem(broken('a'), broken('a'))).toBeNull()
        expect(replacementChatsProblem(broken('a'), broken('a'), 'character')).toBeNull()
    })

    test('(G) N4-R4 a list that adds a holder of the broken id is refused, whichever shape the second one has', () => {
        expect(characterListProblem(live(), [broken('a'), broken('a'), good('b')])).toEqual(expect.stringMatching(/\.chats/))
        expect(characterListProblem(live(), [broken('a'), good('a'), good('b')])).not.toBeNull()
        expect(characterListProblem(live(), [good('a'), broken('a'), good('b')])).not.toBeNull()
    })

    test('(G) a list never carries more broken holders of an id than the page does, even at the same holder count', () => {
        expect(characterListProblem([broken('a'), good('a')], [broken('a'), good('a')])).toBeNull()
        expect(characterListProblem([broken('a'), good('a')], [broken('a'), broken('a')])).toEqual(expect.stringMatching(/characters\[1\]\.chats/))
    })

    test('(G) N4-G1 a broken character with a new id, or an id the page holds well formed, is refused', () => {
        expect(characterListProblem(live(), [broken('a'), good('b'), broken('c')])).toEqual(expect.stringMatching(/characters\[2\]\.chats/))
        expect(characterListProblem(live(), [broken('a'), broken('b')])).toEqual(expect.stringMatching(/characters\[1\]\.chats/))
    })

    test('(G) a broken character with no id is refused though the page holds a broken one', () => {
        expect(characterListProblem(live(), [broken('a'), good('b'), broken(undefined)])).not.toBeNull()
    })

    test('(G) a single-character write is refused unless the replaced character is broken with the same id', () => {
        expect(replacementChatsProblem(broken('a'), good('a'), 'character')).toEqual(expect.stringMatching(/\.chats/))
        expect(replacementChatsProblem(broken('a'), broken('b'), 'character')).toEqual(expect.stringMatching(/\.chats/))
        expect(replacementChatsProblem(broken('a'), undefined, 'character')).toEqual(expect.stringMatching(/\.chats/))
        expect(singleCharacterProblem(broken('a'), broken('b'))).not.toBeNull()
    })

    test('(G) a well-formed character is not judged by the replaced one', () => {
        expect(replacementChatsProblem(good('a'), broken('b'), 'character')).toBeNull()
    })
})
