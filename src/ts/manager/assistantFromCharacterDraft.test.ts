// @vitest-environment node

/**
 * The pure rules of the create-from-a-character preview (#2366 UI stage): which library entries can be a source, the read of a live
 * or archived source, the draft defaults, the status-name checks and the engine selection. All are diagnostic tests of a new module
 * (their power comes from the scratch mutants); the stub fixture is made by the real stub producer, `stubFromEntry`.
 *
 * REAL: the draft module, the mapping, `applyCharacterDefaults`, `namedRestoreFailureText`. MOCKED: `stores.svelte` (a plain
 * `DBState`) and the cold reader (an injected dep, as the module's own seam offers).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ColdCopyOutcome } from '../process/coldCharacterRestore'
import type { character, Database } from '../storage/database.svelte'

const store = vi.hoisted(() => ({ db: { characters: [] as unknown[] } }))
vi.mock('../stores.svelte', () => ({ DBState: store }))

import { language } from '../../lang'
import { namedRestoreFailureText } from '../process/coldRestoreText'
import { stubFromEntry } from '../storage/store2/codec/stub'
import type { ShardEntry } from '../storage/store2/format'
import {
    canCreate, draftFromCharacter, findLibrarySource, isArchivedSource, isLibrarySource, librarySources, readLibrarySource, selectedCount,
    selectionOf, stateNameProblem, type FromCharacterDraft,
} from './assistantFromCharacterDraft'

const hex = (digit: string) => digit.repeat(64)
const key = (digit: string, ext = 'png') => `assets/${hex(digit)}.${ext}`

function makeChar(chaId: string, extra: Record<string, unknown> = {}): character {
    return { chaId, name: `Name ${chaId}`, type: 'character', desc: '', personality: '', scenario: '', systemPrompt: '', creatorNotes: '', image: '', emotionImages: [], additionalAssets: [], chats: [], ...extra } as unknown as character
}

/** A stub as the real producer makes it, from a shard entry. */
function makeStub(chaId: string, extra: Partial<ShardEntry> = {}): character {
    const entry = { u: `unit-${chaId}`, type: 'character', name: `Archived ${chaId}`, image: key('9'), chaId, creatorNotes: 'notes', chatPage: 0, firstMsgIndex: 0, tags: [], creator: '', chats: [{}], ...extra } as unknown as ShardEntry
    return stubFromEntry(entry) as unknown as character
}

function emotions(count: number, badAt: number[] = []): Array<[string, string]> {
    return Array.from({ length: count }, (_, index) => [`emo${index}`, badAt.includes(index) ? 'not a key' : key(String(index % 10), 'png')] as [string, string])
}

beforeEach(() => {
    store.db = { characters: [] }
})

describe('isLibrarySource and the library lookups', () => {
    test('a live character, an archived stub and a private character are sources; a group and a trashed character are not', () => {
        const live = makeChar('live')
        const stub = makeStub('stub')
        const priv = makeChar('priv', { license: 'private' })
        const group = makeChar('group', { type: 'group' })
        const trashed = makeChar('trashed', { trashTime: 5 })
        store.db.characters = [live, stub, priv, group, trashed]

        expect([live, stub, priv].map((slot) => isLibrarySource(slot))).toEqual([true, true, true])
        expect([group, trashed].map((slot) => isLibrarySource(slot))).toEqual([false, false])
        expect(librarySources().map((slot) => slot.chaId)).toEqual(['live', 'stub', 'priv'])
        expect(findLibrarySource('stub')).toBe(stub)
        expect(findLibrarySource('group')).toBeUndefined()
        expect(findLibrarySource('trashed')).toBeUndefined()
    })

    test('a stub row carries the name and the image the producer copies', () => {
        const stub = makeStub('s1')
        expect(isArchivedSource(stub)).toBe(true)
        expect(isArchivedSource(makeChar('live'))).toBe(false)
        expect(stub.name).toBe('Archived s1')
        expect(stub.image).toBe(key('9'))
    })
})

describe('readLibrarySource', () => {
    test('a live slot is returned at once and the cold reader is never called', async () => {
        const live = makeChar('live')
        const readCold = vi.fn()
        const read = await readLibrarySource(live, { readCold })
        expect(read).toEqual({ ok: true, source: live })
        expect(readCold).not.toHaveBeenCalled()
    })

    test('a stub is read once through the dep, and the copy gets the character defaults', async () => {
        const stub = makeStub('stub')
        const copy = { chaId: 'stub', name: 'Full copy', desc: 'Full description' } as unknown as character
        const readCold = vi.fn(async (): Promise<ColdCopyOutcome> => ({ status: 'ok', character: copy }))
        const stubJson = JSON.stringify(stub)
        const read = await readLibrarySource(stub, { readCold })
        expect(readCold).toHaveBeenCalledTimes(1)
        expect(readCold).toHaveBeenCalledWith(stub)
        expect(read.ok).toBe(true)
        if (read.ok === true) {
            expect(read.source).toBe(copy)
            expect((read.source as { type?: string }).type).toBe('character')
            expect((read.source as { emotionImages?: unknown }).emotionImages).toEqual([])
        }
        expect(isArchivedSource(stub)).toBe(true)
        expect(JSON.stringify(stub)).toBe(stubJson)
    })

    test('a copy that turns out to be a group is refused with the group word', async () => {
        const stub = makeStub('stub')
        const read = await readLibrarySource(stub, { readCold: async () => ({ status: 'ok', character: makeChar('stub', { type: 'group' }) }) })
        expect(read).toEqual({ ok: false, text: language.charBulkSkipGroup })
    })

    test.each([
        ['missing', { status: 'missing' } as ColdCopyOutcome, 'missing'],
        ['mismatch', { status: 'mismatch' } as ColdCopyOutcome, 'mismatch'],
        ['unreadable with no kind', { status: 'unreadable', error: new Error('x') } as ColdCopyOutcome, 'unreadable'],
        ['unavailable', { status: 'unreadable', error: new Error('x'), kind: 'unavailable' } as ColdCopyOutcome, 'unavailable'],
        ['damaged', { status: 'unreadable', error: new Error('x'), kind: 'damaged' } as ColdCopyOutcome, 'damaged'],
    ] as const)('a %s read gives its own named failure text', async (_label, outcome, reason) => {
        const stub = makeStub('stub')
        const read = await readLibrarySource(stub, { readCold: async () => outcome })
        expect(read).toEqual({ ok: false, text: namedRestoreFailureText('Archived stub', reason) })
    })

    test('missing and mismatch share the data-loss wording and the other reasons each have their own', () => {
        const texts = new Set((['missing', 'unreadable', 'unavailable', 'damaged', 'mismatch'] as const).map((reason) => namedRestoreFailureText('X', reason)))
        expect(texts.size).toBe(4)
        expect(namedRestoreFailureText('X', 'missing')).toBe(namedRestoreFailureText('X', 'mismatch'))
    })

    test('a reader that throws reads as an unreadable copy', async () => {
        const stub = makeStub('stub')
        const read = await readLibrarySource(stub, { readCold: async () => { throw new Error('boom') } })
        expect(read).toEqual({ ok: false, text: namedRestoreFailureText('Archived stub', 'unreadable') })
    })
})

describe('draftFromCharacter defaults', () => {
    test('the first 16 usable emotion images start on, in order, and every asset starts off', () => {
        const source = makeChar('c', {
            image: key('7'),
            emotionImages: emotions(18, [2]),
            additionalAssets: [['assetA', key('a'), 'png'], ['assetB', key('b'), 'png']],
        })
        const draft = draftFromCharacter(source, 'manager')
        const emotionCandidates = draft.candidates.filter((candidate) => candidate.origin === 'emotion')
        const on = emotionCandidates.filter((candidate) => candidate.on)
        expect(on).toHaveLength(16)
        expect(on.map((candidate) => candidate.index)).toEqual([0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
        expect(emotionCandidates[2].on).toBe(false)
        expect(emotionCandidates[2].status.ok).toBe(false)
        expect(emotionCandidates[17].on).toBe(false)
        expect(draft.candidates.filter((candidate) => candidate.origin === 'asset').some((candidate) => candidate.on)).toBe(false)
        expect(selectedCount(draft)).toBe(16)
        expect(draft.iconOn).toBe(true)
        expect(draft.parts.map((part) => part.on)).toEqual([true, true, false, false, false])
        expect(draft.candidates.every((candidate) => candidate.label === candidate.name)).toBe(true)
    })

    test('a character with a bad portrait key starts with the icon off, and none has no portrait', () => {
        expect(draftFromCharacter(makeChar('c', { image: 'not a key' }), 'manager').iconOn).toBe(false)
        const none = draftFromCharacter(makeChar('c', { image: '' }), 'grid')
        expect(none.portrait).toBeNull()
        expect(none.iconOn).toBe(false)
        expect(none.entry).toBe('grid')
    })

    test('the draft holds copies: editing it never changes the source', () => {
        const source = makeChar('c', { desc: 'Original', emotionImages: emotions(1) })
        const draft = draftFromCharacter(source, 'manager')
        draft.parts[0].text = 'Edited'
        draft.candidates[0].label = 'Edited label'
        expect(source.desc).toBe('Original')
        expect((source.emotionImages as unknown as string[][])[0][0]).toBe('emo0')
    })
})

describe('state names, cap and selection', () => {
    function draftOf(labels: string[], on = true): FromCharacterDraft {
        const draft = draftFromCharacter(makeChar('c', { emotionImages: emotions(labels.length) }), 'manager')
        draft.candidates.forEach((candidate, index) => {
            candidate.label = labels[index]
            candidate.on = on
        })
        return draft
    }

    test('stateNameProblem reports empty, unusable and duplicate, and nothing for a fine name', () => {
        const draft = draftOf(['fine', '   ', '\u0001', 'twin', ' twin '])
        expect(stateNameProblem(draft, 0)).toBeNull()
        expect(stateNameProblem(draft, 1)).toBe('empty')
        expect(stateNameProblem(draft, 2)).toBe('unusable')
        expect(stateNameProblem(draft, 3)).toBe('duplicate')
        expect(stateNameProblem(draft, 4)).toBe('duplicate')
        draft.candidates[4].on = false
        expect(stateNameProblem(draft, 3)).toBeNull()
    })

    test('canCreate needs every selected name valid, and an unselected bad name does not block it', () => {
        const draft = draftOf(['one', 'two'])
        expect(canCreate(draft)).toBe(true)
        draft.candidates[1].label = 'one'
        expect(canCreate(draft)).toBe(false)
        draft.candidates[1].on = false
        expect(canCreate(draft)).toBe(true)
    })

    test('canCreate refuses more than 16 selected', () => {
        const draft = draftOf(Array.from({ length: 17 }, (_, index) => `n${index}`))
        expect(selectedCount(draft)).toBe(17)
        expect(canCreate(draft)).toBe(false)
        draft.candidates[16].on = false
        expect(canCreate(draft)).toBe(true)
    })

    test('selectionOf sends the composed persona, the portrait only while on, and the selected images under their normalized names', () => {
        const draft = draftFromCharacter(makeChar('c', {
            name: 'Ann',
            desc: '{{char}} <b>x</b>',
            personality: 'Kind',
            scenario: 'Hidden',
            image: key('7'),
            emotionImages: [['happy', key('1')], ['sad', key('2')]],
        }), 'manager')
        draft.name = 'Edited name'
        draft.parts[1].text = 'Edited personality'
        draft.candidates[0].label = '  Joy  '
        draft.candidates[1].on = false

        expect(selectionOf(draft, 'p1')).toEqual({
            presetId: 'p1',
            name: 'Edited name',
            persona: '{{char}} <b>x</b>\n\nEdited personality',
            icon: key('7'),
            states: [{ name: 'Joy', key: key('1') }],
        })
        draft.iconOn = false
        expect(selectionOf(draft, 'p1').icon).toBeNull()
    })
})
