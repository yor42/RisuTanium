// @vitest-environment node
/**
 * The proposal of an Iris suggestion: the arguments are parsed, then read against the stored values of plain
 * characters into one frozen object. Nothing is written. The real registry readers run; only the stores are doubles.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

import { language } from 'src/lang'
import type { character } from 'src/ts/storage/database.svelte'
import { fieldLabelText } from 'src/ts/studio/history/fieldAccess'
import { IRIS_MAX_CHARS } from '../irisDialogue'
import { parseProposalArgs, snapshotProposal, type IrisProposal } from '../irisProposal'

const NAMED = { chaId: 'cha-a', name: 'Alice' }

function owner(extra: Record<string, unknown> = {}): character {
    return {
        type: 'character', chaId: 'cha-a', name: 'Alice', desc: 'old desc', firstMessage: 'hello there',
        creatorNotes: 'english notes\n# `ko`\n한국어 노트', chats: [], chatPage: 0, ...extra,
    } as unknown as character
}

function propose(args: unknown, target: character = owner()): { proposal: IrisProposal } | { error: string } {
    const parsed = parseProposalArgs(args, NAMED)
    if ('error' in parsed) {
        return { error: parsed.error }
    }
    const snapshot = snapshotProposal(target, parsed.parsed)
    return 'error' in snapshot ? { error: snapshot.error } : { proposal: snapshot.proposal }
}

const errorOf = (args: unknown, target?: character): string => {
    const result = propose(args, target)
    if ('proposal' in result) {
        throw new Error('expected a refusal')
    }
    return result.error
}

const proposalOf = (args: unknown, target?: character): IrisProposal => {
    const result = propose(args, target)
    if ('error' in result) {
        throw new Error(result.error)
    }
    return result.proposal
}

const hosts = (prefix: string, count: number): string => Array.from({ length: count }, (_, i) => `//${prefix}${i}.invalid`).join(' ')

describe('parsing the arguments', () => {
    test('a non-object, an unknown key, zero fields and a non-string are refused', () => {
        expect(errorOf('x')).toMatch(/object/)
        expect(errorOf(null)).toMatch(/object/)
        expect(errorOf({ alternateGreetings: ['a'] })).toMatch(/alternateGreetings.*cannot be suggested.*name, description/)
        expect(errorOf({})).toMatch(/at least one field/)
        expect(errorOf({ id: '' })).toMatch(/at least one field/)
        expect(errorOf({ description: 5 })).toMatch(/must be a string/)
        expect(errorOf({ creatorNotes: 'text' })).toMatch(/creatorNotes/)
        expect(errorOf({ creatorNotes: { text: 5 } })).toMatch(/creatorNotes/)
        expect(errorOf({ creatorNotes: { language: 3, text: 'x' } })).toMatch(/creatorNotes/)
    })

    test('an id may be empty or name the bound character and nothing else', () => {
        expect(proposalOf({ id: '', description: 'new' }).changes).toHaveLength(1)
        expect(proposalOf({ id: 'cha-a', description: 'new' }).changes).toHaveLength(1)
        expect(proposalOf({ id: 'Alice', description: 'new' }).changes).toHaveLength(1)
        expect(errorOf({ id: 'cha-b', description: 'new' })).toMatch(/only to the open character, Alice/)
        expect(errorOf({ id: 7, description: 'new' })).toMatch(/only to the open character/)
    })

    test('a name is one line of at most 200 units, and no value is over the cap', () => {
        expect(errorOf({ name: 'two\nlines' })).toMatch(/one line/)
        expect(errorOf({ name: 'cr\rname' })).toMatch(/one line/)
        expect(errorOf({ name: 'n'.repeat(201) })).toMatch(/one line/)
        expect(proposalOf({ name: 'n'.repeat(200) }).changes[0].after).toHaveLength(200)
        expect(errorOf({ description: 'd'.repeat(IRIS_MAX_CHARS + 1) })).toMatch(/too long/)
        expect(errorOf({ creatorNotes: { text: 'n'.repeat(IRIS_MAX_CHARS + 1) } })).toMatch(/too long/)
        expect(proposalOf({ description: 'd'.repeat(IRIS_MAX_CHARS) }).changes[0].afterSize.chars).toBe(IRIS_MAX_CHARS)
    })

    test('creator notes text with a section header line is refused', () => {
        expect(errorOf({ creatorNotes: { text: 'a\n# `fr`\nb' } })).toMatch(/# `/)
        expect(errorOf({ creatorNotes: { text: '# `fr`\nb' } })).toMatch(/# `/)
    })
})

describe('reading the stored values', () => {
    test('every field is kept in apply order with its label, sizes and a frozen shape', () => {
        const proposal = proposalOf({
            backgroundEmbedding: '<b>bg</b>', creatorNotes: { text: 'new en' }, greeting: 'line one\nline two',
            description: 'new desc', name: 'Alicia', replaceGlobalNote: 'note',
        }, owner({ backgroundHTML: 'old bg', replaceGlobalNote: 'old note' }))
        expect(proposal.changes.map((change) => change.path)).toEqual(['name', 'desc', 'firstMessageFix', 'replaceGlobalNoteFix', 'backgroundHTML', 'creatorNotes'])
        const desc = proposal.changes[1]
        expect(desc.label).toBe(fieldLabelText('desc', language))
        expect(desc.before).toEqual({ had: true, value: 'old desc' })
        expect(desc.beforeSize).toEqual({ chars: 8, lines: 1 })
        expect(desc.afterSize).toEqual({ chars: 8, lines: 1 })
        expect(proposal.changes[2].afterSize).toEqual({ chars: 17, lines: 2 })
        expect(proposal.chaId).toBe('cha-a')
        expect(proposal.characterName).toBe('Alice')
        expect(proposal.key).toBe('dialogue:cha-a')
        expect(Object.isFrozen(proposal)).toBe(true)
        expect(Object.isFrozen(proposal.changes)).toBe(true)
        expect(Object.isFrozen(proposal.changes[0])).toBe(true)
        expect(Object.isFrozen(proposal.changes[1].before)).toBe(true)
        expect(Object.isFrozen(proposal.changes[1].beforeSize)).toBe(true)
        expect(Object.isFrozen(proposal.addedHosts)).toBe(true)
    })

    test('the stored character is not touched', () => {
        const target = owner()
        const copy = structuredClone(target)
        proposalOf({ description: 'new', name: 'Z', creatorNotes: { text: 'x' } }, target)
        expect(target).toEqual(copy)
    })

    test('two proposals on the same owner and arguments have different ids', () => {
        const first = proposalOf({ description: 'new' })
        const second = proposalOf({ description: 'new' })
        expect(first.id).not.toBe(second.id)
    })

    test('an absent description, name or creator notes is refused; an absent first message, global note or background is accepted', () => {
        expect(errorOf({ description: 'x' }, owner({ desc: undefined }))).toMatch(/cannot be filled/)
        expect(errorOf({ name: 'x' }, owner({ name: undefined }))).toMatch(/cannot be filled/)
        expect(errorOf({ creatorNotes: { text: 'x' } }, owner({ creatorNotes: undefined }))).toMatch(/cannot be filled/)
        const filled = proposalOf({ greeting: 'hi', replaceGlobalNote: 'g', backgroundEmbedding: 'b' }, owner({ firstMessage: undefined }))
        expect(filled.changes.map((change) => change.before)).toEqual([{ had: false }, { had: false }, { had: false }])
        expect(filled.changes[0].beforeSize).toEqual({ chars: 0, lines: 0 })
    })

    test('a value that is not text, a private character, a group and an unchanged text are refused', () => {
        expect(errorOf({ greeting: 'x' }, owner({ firstMessage: 5 }))).toMatch(/cannot change/)
        expect(errorOf({ description: 'x' }, owner({ license: 'private' }))).toMatch(/cannot be changed from Iris/)
        expect(errorOf({ description: 'x' }, owner({ type: 'group' }))).toMatch(/cannot be changed from Iris/)
        expect(errorOf({ description: 'old desc' })).toMatch(/already holds this text/)
        expect(errorOf({ description: 'new', greeting: 'hello there' })).toMatch(/already holds this text/)
    })
})

describe('creator notes sections', () => {
    test('a language the note lacks is refused naming the existing sections, and en on a plain note is accepted', () => {
        expect(errorOf({ creatorNotes: { language: 'fr', text: 'x' } })).toMatch(/no "fr" section.*ko, en/)
        const plain = proposalOf({ creatorNotes: { text: 'new en' } }, owner({ creatorNotes: 'just plain' }))
        expect(plain.changes[0].before).toEqual({ had: true, value: 'just plain' })
        expect(plain.changes[0].language).toBe('en')
    })

    test('a ko edit names the language, and the section is the before value', () => {
        const proposal = proposalOf({ creatorNotes: { language: 'ko', text: '새 노트' } })
        const change = proposal.changes[0]
        expect(change.language).toBe('ko')
        expect(change.before).toEqual({ had: true, value: '한국어 노트' })
        expect(change.label).toBe(`${fieldLabelText('creatorNotes', language)} (${new Intl.DisplayNames(['ko', 'en'], { type: 'language' }).of('ko')})`)
    })

    test('untagged text beside an en section would be lost, so it is refused', () => {
        expect(errorOf({ creatorNotes: { text: 'x' } }, owner({ creatorNotes: 'untagged\n# `en`\nE' }))).toMatch(/untagged text/)
    })
})

describe('the outside-link warning', () => {
    test('a host is reported for a first message, a background embedding and a creator notes section', () => {
        expect(proposalOf({ greeting: 'see https://x.invalid/a' }).addedHosts).toEqual(['x.invalid'])
        expect(proposalOf({ backgroundEmbedding: '<img src="//y.invalid/i.png">' }, owner({ backgroundHTML: 'b' })).addedHosts).toEqual(['y.invalid'])
        expect(proposalOf({ creatorNotes: { text: '![](https://z.invalid/i.png)' } }).addedHosts).toEqual(['z.invalid'])
    })

    test('a description, a name and a global note replacement never warn', () => {
        const proposal = proposalOf({ description: 'https://a.invalid', name: 'https://b.invalid', replaceGlobalNote: 'https://c.invalid' }, owner({ replaceGlobalNote: 'g' }))
        expect(proposal.addedHosts).toEqual([])
        expect(proposal.addedMore).toBe(0)
    })

    test('a host that is only in another section of the notes is reported when the edited section adds it', () => {
        const stored = owner({ creatorNotes: 'english\n# `ko`\nsee https://k.invalid/' })
        expect(proposalOf({ creatorNotes: { text: 'now https://k.invalid/x' } }, stored).addedHosts).toEqual(['k.invalid'])
    })

    test('a host the same section already links to is not reported again', () => {
        const stored = owner({ firstMessage: 'old https://a.invalid/p' })
        expect(proposalOf({ greeting: 'new https://a.invalid/q' }, stored).addedHosts).toEqual([])
    })

    test('two changes that each add 15 hosts give the first 20 names and 10 more', () => {
        const proposal = proposalOf({ greeting: hosts('g', 15), backgroundEmbedding: hosts('b', 15) }, owner({ backgroundHTML: 'b' }))
        expect(proposal.addedHosts).toEqual([
            ...Array.from({ length: 15 }, (_, i) => `g${i}.invalid`),
            ...Array.from({ length: 5 }, (_, i) => `b${i}.invalid`),
        ])
        expect(proposal.addedMore).toBe(10)
    })
})
