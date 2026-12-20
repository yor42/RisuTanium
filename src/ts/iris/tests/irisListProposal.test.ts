// @vitest-environment node
/**
 * The proposal of an Iris list suggestion: the model's arguments are parsed, then read against the stored rows of plain
 * characters into one frozen object. Nothing is written. The real parser, planner and Studio row models run; only the
 * stores and the not-yet-added list-row wording are doubles.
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
vi.mock('src/lang', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/lang')>()
    return {
        ...actual,
        language: {
            ...actual.language,
            iris: {
                ...actual.language.iris,
                listRow: '{op}: {name}',
                listOpAdd: 'Add',
                listOpChange: 'Change',
                listOpDelete: 'Delete',
                listOpMove: 'Move',
                listOpAddFolder: 'Create folder',
                listOpRenameFolder: 'Rename folder',
                listOpMoveFolder: 'Move folder',
                listOpDeleteFolder: 'Delete folder',
                listOn: 'on',
                listOff: 'off',
            },
        },
    }
})

import type { character } from 'src/ts/storage/database.svelte'
import { IRIS_MAX_CHARS } from '../irisDialogue'
import { parseProposalArgs, snapshotProposal } from '../irisProposal'
import {
    IRIS_REGEX_SHOWN_MAX,
    loreReadName,
    noteName,
    parseListArgs,
    readLoreEntries,
    snapshotListProposal,
} from '../irisListProposal'
import { loreAddEntry, loreAddFolder, type LoreOp } from 'src/ts/studio/edit/loreListOps'
import type { LiveReader } from 'src/ts/studio/history/historyModel'
import { isListProposal, type IrisListName, type IrisListProposal } from '../irisListKind'
import { callIrisListTool } from '../irisListTools'
import { registerIrisProposalSink } from '../irisProposalSink'
import { irisTargetFromSubject, registerIrisTarget } from '../irisTarget'
import type { RunSubject } from 'src/ts/process/chatOrigin'
import type { ToolLoopState } from 'src/ts/process/request/toolLoop'

const NAMED = { chaId: 'cha-a', name: 'Alice' }
const FOLDER_KEY = 'folder:f1'

const entry = (n: number, extra: Record<string, unknown> = {}) => ({ key: `k${n}`, comment: `E${n}`, content: `c${n}`, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2, ...extra })
const script = (n: number, extra: Record<string, unknown> = {}) => ({ comment: `S${n}`, in: `in${n}`, out: `out${n}`, type: 'editinput', ...extra })

function owner(extra: Record<string, unknown> = {}): character {
    return {
        type: 'character', chaId: 'cha-a', name: 'Alice', desc: 'd', firstMessage: 'hi', chats: [], chatPage: 0,
        globalLore: [{ ...entry(0), mode: 'folder', key: FOLDER_KEY, comment: 'F' }, entry(1, { folder: FOLDER_KEY }), entry(2), entry(3, { id: 'u3' })],
        customscript: [script(0), script(1), script(2)],
        alternateGreetings: ['G0', 'G1', 'G2'],
        ...extra,
    } as unknown as character
}

function propose(list: IrisListName, args: unknown, target: character = owner()): { proposal: IrisListProposal } | { error: string } {
    const parsed = parseListArgs(list, args, NAMED)
    if ('error' in parsed) {
        return { error: parsed.error }
    }
    const snapshot = snapshotListProposal(target, parsed.parsed)
    return 'error' in snapshot ? { error: snapshot.error } : { proposal: snapshot.proposal }
}

const errorOf = (list: IrisListName, args: unknown, target?: character): string => {
    const result = propose(list, args, target)
    if ('proposal' in result) {
        throw new Error('expected a refusal')
    }
    return result.error
}

const proposalOf = (list: IrisListName, args: unknown, target?: character): IrisListProposal => {
    const result = propose(list, args, target)
    if ('error' in result) {
        throw new Error(result.error)
    }
    return result.proposal
}

describe('parsing', () => {
    test('T-S1 more than 10 changes, no change, an unknown key and a bad op are refused', () => {
        const many = Array.from({ length: 11 }, () => ({ op: 'delete', index: 2, name: 'E2' }))
        expect(errorOf('globalLore', { changes: many })).toMatch(/at most 10/)
        expect(errorOf('globalLore', { changes: [] })).toMatch(/at least one/)
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 2, name: 'E2' }], extra: 1 })).toMatch(/cannot be suggested/)
        expect(errorOf('globalLore', { changes: [{ op: 'copy', index: 2 }] })).toMatch(/must be one of add, change, delete, move/)
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 2, name: 'E2', content: 'x' }] })).toMatch(/takes no settings/)
    })

    test('T-S1 exactly 10 changes are accepted, and an argument of another list kind is refused per change', () => {
        const rows = Array.from({ length: 12 }, (_, n) => entry(n))
        const ten = Array.from({ length: 10 }, (_, n) => ({ op: 'delete', index: n, name: `E${n}` }))
        expect(proposalOf('globalLore', { changes: ten }, owner({ globalLore: rows })).changes).toHaveLength(10)
        expect(errorOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', keys: ['x'] }] })).toMatch(/"keys" cannot be set here/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', in: 'x' }] })).toMatch(/"in" cannot be set here/)
        expect(errorOf('alternateGreetings', { changes: [{ op: 'change', index: 1, name: 'G1', text: 'x' }] })).toMatch(/"name" cannot be set here/)
        // The refusal is per change: a later change that carries an argument of another list is refused too.
        expect(errorOf('customscript', { changes: [{ op: 'delete', index: 0, name: 'S0' }, { op: 'delete', index: 1, name: 'S1', content: 'x' }] })).toMatch(/Change 2: "content" cannot be set here/)
    })

    test('a foreign id, a fractional index, an over-long key list and a text on a delete or move are refused', () => {
        expect(errorOf('globalLore', { id: 'cha-b', changes: [{ op: 'delete', index: 2, name: 'E2' }] })).toMatch(/only to the open character/)
        expect(proposalOf('globalLore', { id: 'cha-a', changes: [{ op: 'delete', index: 2, name: 'E2' }] }).changes).toHaveLength(1)
        expect(proposalOf('globalLore', { id: 'Alice', changes: [{ op: 'delete', index: 2, name: 'E2' }] }).changes).toHaveLength(1)
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 1.5, name: 'E2' }] })).toMatch(/"index" must be a whole number/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'n', keys: ['x'.repeat(IRIS_MAX_CHARS - 1), 'y'.repeat(IRIS_MAX_CHARS - 1)] }] })).toMatch(/too long/)
        expect(errorOf('alternateGreetings', { changes: [{ op: 'move', index: 0, before: 2, text: 'x' }] })).toMatch(/a move takes no "text"/)
        expect(errorOf('alternateGreetings', { changes: [{ op: 'delete', index: 0, text: 'x' }] })).toMatch(/a delete takes no "text"/)
    })

    test('a character that is private or a group is refused, and a greeting list that holds a non-text is not read', () => {
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 2, name: 'E2' }] }, owner({ license: 'private' }))).toMatch(/cannot be changed from Iris/)
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 2, name: 'E2' }] }, owner({ type: 'group' }))).toMatch(/cannot be changed from Iris/)
        expect(errorOf('alternateGreetings', { changes: [{ op: 'delete', index: 0 }] }, owner({ alternateGreetings: ['G0', 5] }))).toMatch(/cannot be read now/)
    })

    test('a move whose anchor is deleted by a later change of the suggestion is refused as well as by an earlier one', () => {
        const later = [{ op: 'move', index: 3, name: 'E3', before: 2 }, { op: 'delete', index: 2, name: 'E2' }]
        expect(errorOf('globalLore', { changes: later })).toMatch(/an entry this suggestion deletes/)
        expect(errorOf('globalLore', { changes: [...later].reverse() })).toMatch(/an entry this suggestion deletes/)
    })

    test('T-S2 a text over the shared character limit, and a multi-line or long name, are refused', () => {
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', content: 'x'.repeat(IRIS_MAX_CHARS + 1) }] })).toMatch(/too long/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'a\nb' }] })).toMatch(/one line/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'a'.repeat(201) }] })).toMatch(/at most 200/)
        expect(errorOf('alternateGreetings', { changes: [{ op: 'add', text: '' }] })).toMatch(/cannot be empty/)
    })

    // Plan table: T-S4 (lore keys) and T-S5 (coupling).
    test('T-S3 lore keys: a comma needs useRegex, a regex key must compile, and useRegex excludes selective and always active', () => {
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'n', keys: ['a,b'] }] })).toMatch(/comma|key/i)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'n', useRegex: true, keys: ['/(/g'] }] })).toMatch(/key|regex|compile/i)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'n', useRegex: true, selective: true }] })).toMatch(/useRegex|selective/i)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'n', useRegex: true, alwaysActive: true }] })).toMatch(/useRegex|always/i)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'n', insertOrder: 1001 }] })).toMatch(/0 to 1000/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'n', insertOrder: 1.5 }] })).toMatch(/0 to 1000/)
        expect(proposalOf('globalLore', { changes: [{ op: 'add', comment: 'n', useRegex: true, keys: ['/a+/gi'] }] }).changes).toHaveLength(1)
    })

    // Plan table: T-S3 (regex find).
    test('T-S4 a regex script needs a known type, a compiling non-empty find and a string or null flags', () => {
        expect(errorOf('customscript', { changes: [{ op: 'add', comment: 'n', in: 'a', type: 'nope' }] })).toMatch(/"type" must be one of/)
        expect(errorOf('customscript', { changes: [{ op: 'add', comment: 'n', in: '(' }] })).toBeTruthy()
        expect(errorOf('customscript', { changes: [{ op: 'add', comment: 'n' }] })).toMatch(/non-empty "in"/)
        expect(errorOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', flags: 3 }] })).toMatch(/"flags"/)
        const added = proposalOf('customscript', { changes: [{ op: 'add', comment: 'n', in: 'a', out: 'b', flags: 'gi' }] })
        expect(added.changes[0]).toMatchObject({ op: 'add' })
    })

    // Plan table: T-S7 (folder row) and T-S8 (name check).
    test('T-S5 a name that does not match the stored entry, a missing or out-of-range index, and a folder row are refused', () => {
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 2, name: 'Wrong' }] })).toMatch(/name|E2/)
        expect(errorOf('globalLore', { changes: [{ op: 'delete', name: 'E2' }] })).toMatch(/"index" is required/)
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 99, name: 'E2' }] })).toBeTruthy()
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 0, name: 'F' }] })).toBeTruthy()
        expect(errorOf('customscript', { changes: [{ op: 'delete', index: 1, name: 'S2' }] })).toBeTruthy()
        expect(errorOf('alternateGreetings', { changes: [{ op: 'delete', index: 5 }] })).toBeTruthy()
    })

    test('T-S6 one entry may be the target of one change only, and a change that changes nothing is refused', () => {
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 2, name: 'E2' }, { op: 'change', index: 2, name: 'E2', content: 'x' }] })).toMatch(/once|target|same/i)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', content: 'c2' }] })).toMatch(/already|nothing|same/i)
    })
})

describe('the rules a change is read against', () => {
    const nameAt = (target: character, index: number): string => {
        const read = readLoreEntries(target, [index])
        if ('error' in read) throw new Error(read.error)
        return (read.entries[0] as { name: string }).name
    }

    // Plan table: no row; added with the validation rules.
    test('T-S15 a stored field of the wrong kind refuses a change of that field, and an absent field is read as absent', () => {
        const target = owner({ globalLore: [
            entry(0, { comment: 5 }),
            entry(1, { insertorder: 'x' }),
            entry(2, { useRegex: 'yes' }),
            entry(3, { insertorder: Number.NaN }),
        ] })
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 0, name: nameAt(target, 0), comment: 'x' }] }, target)).toMatch(/"comment" that is not text/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 1, name: 'E1', insertOrder: 5 }] }, target)).toMatch(/"insertorder" that is not a number/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', useRegex: true }] }, target)).toMatch(/"useRegex" that is not true or false/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 3, name: 'E3', insertOrder: 5 }] }, target)).toBeTruthy()

        const bare: Record<string, unknown> = entry(1)
        delete bare.selective
        const proposal = proposalOf('globalLore', { changes: [{ op: 'change', index: 0, name: 'E1', selective: true }] }, owner({ globalLore: [bare] }))
        if (proposal.list !== 'globalLore') throw new Error('list')
        const change = proposal.changes[0]
        if (change.op !== 'change') throw new Error('op')
        expect(change.before.selective).toEqual({ had: false })
    })

    // Plan table: no row; added with the validation rules.
    test('T-S16 a change is held to the coupling and key rules of the entry it ends as', () => {
        const target = owner({ globalLore: [entry(0), entry(1), entry(2, { useRegex: true, key: '/a/g' }), entry(3, { useRegex: true })] })
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', selective: true }] }, target)).toMatch(/regex keys cannot also be selective/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', alwaysActive: true }] }, target)).toMatch(/regex keys cannot also be always active/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 1, name: 'E1', keys: ['a,b'] }] }, target)).toMatch(/comma/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', keys: ['/(/g'] }] }, target)).toMatch(/does not compile/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 1, name: 'E1', useRegex: true, keys: ['/(/g'] }] }, target)).toMatch(/does not compile/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', keys: ['a', 'b,c'] }] }, target)).toMatch(/cannot be stored as separate regex keys/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'n', useRegex: true, keys: ['a', 'b,c'] }] }, target)).toMatch(/cannot be stored as separate regex keys/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: 3, name: 'E3', secondaryKeys: ['/(/g'] }] }, target)).toMatch(/does not compile/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'n', insertOrder: -1 }] })).toMatch(/0 to 1000/)
        expect(proposalOf('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', keys: ['/b+/gi', 'c'] }] }, target).changes).toHaveLength(1)
    })

    // Plan table: no row; added with the validation rules.
    test('T-S17 a regex script is held to the pattern, the flags in effect and a non-empty find, on an add and on a change', () => {
        const target = owner({ customscript: [
            script(0),
            script(1, { in: 'a', flag: 'u', ableFlag: true }),
            script(2, { in: 'x', flag: 'u', ableFlag: false }),
            script(3, { in: '\\-' }),
        ] })
        // `\-` is a valid escape without the u flag and an invalid one with it.
        expect(proposalOf('customscript', { changes: [{ op: 'add', comment: 'n', in: '\\-' }] }, target).changes).toHaveLength(1)
        expect(errorOf('customscript', { changes: [{ op: 'add', comment: 'n', in: '\\-', flags: 'u' }] }, target)).toMatch(/does not compile with the flags in effect/)
        expect(errorOf('customscript', { changes: [{ op: 'change', index: 0, name: 'S0', in: '(' }] }, target)).toMatch(/does not compile with the flags in effect/)
        expect(errorOf('customscript', { changes: [{ op: 'change', index: 0, name: 'S0', in: '' }] }, target)).toMatch(/"in" cannot be empty/)
        // The flag text of the stored script is in effect only while its ableFlag is on.
        expect(errorOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', in: '\\-' }] }, target)).toMatch(/does not compile with the flags in effect/)
        expect(proposalOf('customscript', { changes: [{ op: 'change', index: 2, name: 'S2', in: '\\-' }] }, target).changes).toHaveLength(1)
        // A flag change is read together with the stored find.
        expect(errorOf('customscript', { changes: [{ op: 'change', index: 3, name: 'S3', flags: 'u' }] }, target)).toMatch(/does not compile with the flags in effect/)
    })

    test('a regex script that cannot be read as one is not a target', () => {
        const target = owner({ customscript: [script(0), { comment: 'bad', in: 5, out: 'x', type: 'editinput' }] })
        expect(errorOf('customscript', { changes: [{ op: 'delete', index: 1, name: 'bad' }] }, target)).toMatch(/not a readable regex script/)
    })
})

describe('a built proposal', () => {
    // Plan table: T-S9 (frozen proposal).
    test('T-S7 a lore proposal is frozen, carries its list and labels, and the guard tells it from a field proposal', () => {
        const proposal = proposalOf('globalLore', { changes: [
            { op: 'add', comment: 'New', keys: ['x'], content: 'body' },
            { op: 'change', index: 2, name: 'E2', content: 'new' },
            { op: 'delete', index: 1, name: 'E1' },
            { op: 'move', index: 3, name: 'E3', before: 2 },
        ] })
        expect(proposal.list).toBe('globalLore')
        expect(Object.isFrozen(proposal)).toBe(true)
        expect(Object.isFrozen(proposal.changes)).toBe(true)
        expect(Object.isFrozen(proposal.changes[0])).toBe(true)
        expect(proposal.changes.map((change) => change.label)).toEqual(['Add: New', 'Change: E2', 'Delete: E1', 'Move: E3'])
        expect(isListProposal(proposal)).toBe(true)
        expect(proposal).toMatchObject({ chaId: 'cha-a', characterName: 'Alice' })
        const field = parseProposalArgs({ description: 'new' }, NAMED)
        if ('error' in field) throw new Error(field.error)
        const snapshot = snapshotProposal(owner(), field.parsed)
        if ('error' in snapshot) throw new Error(snapshot.error)
        expect(isListProposal(snapshot.proposal)).toBe(false)
    })

    // Plan table: T-S9 (no live view).
    test('T-S8 the proposal stores no view of the live rows: editing the character afterwards leaves it as it was', () => {
        const target = owner()
        const proposal = proposalOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', out: 'zzz' }] }, target)
        const before = JSON.stringify(proposal)
        ;(target.customscript as unknown as Array<Record<string, unknown>>)[1].out = 'edited later'
        expect(JSON.stringify(proposal)).toBe(before)
    })

    // Plan table: no row; guards the greeting snapshot.
    test('T-S9 a greeting proposal snapshots the array it was read from', () => {
        const proposal = proposalOf('alternateGreetings', { changes: [{ op: 'change', index: 1, text: 'G1b' }, { op: 'add', text: 'G3' }] })
        expect(proposal.list).toBe('alternateGreetings')
        if (proposal.list !== 'alternateGreetings') throw new Error('list')
        expect(proposal.snapshot).toEqual(['G0', 'G1', 'G2'])
        expect(proposal.changes.map((change) => change.op)).toEqual(['change', 'add'])
    })

    // Plan table: T-S12 (ids never repeat).
    test('T-S10 the proposal ids come from the list module and never repeat', () => {
        const a = proposalOf('alternateGreetings', { changes: [{ op: 'add', text: 'x' }] })
        const b = proposalOf('alternateGreetings', { changes: [{ op: 'add', text: 'x' }] })
        expect(a.id).toMatch(/^iris-list-\d+$/)
        expect(b.id).not.toBe(a.id)
    })

    test('T-S12 the field proposal and the list proposal issue different first ids', () => {
        const field = parseProposalArgs({ description: 'new' }, NAMED)
        if ('error' in field) throw new Error(field.error)
        const snapshot = snapshotProposal(owner(), field.parsed)
        if ('error' in snapshot) throw new Error(snapshot.error)
        const list = proposalOf('alternateGreetings', { changes: [{ op: 'add', text: 'x' }] })
        expect(list.id.startsWith('iris-list-')).toBe(true)
        expect(snapshot.proposal.id.startsWith('iris-list-')).toBe(false)
        expect(snapshot.proposal.id).not.toBe(list.id)
    })

    test('links added by a regex out, a greeting or lore content are warned of', () => {
        const regex = proposalOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', out: 'see https://tracker.invalid/x' }] })
        expect(regex.addedHosts).toContain('tracker.invalid')
        const greeting = proposalOf('alternateGreetings', { changes: [{ op: 'add', text: 'go https://greet.invalid/y' }] })
        expect(greeting.addedHosts).toContain('greet.invalid')
        const lore = proposalOf('globalLore', { changes: [{ op: 'add', comment: 'n', content: 'at https://lore.invalid/z' }] })
        expect(lore.addedHosts).toContain('lore.invalid')
    })
})

describe('a regex change of the type or the flags shows the whole script', () => {
    const rowOf = (args: Record<string, unknown>, target: character = owner()) => {
        const change = proposalOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', ...args }] }, target).changes[0]
        if (change.op !== 'change') throw new Error('not a change row')
        return change.row
    }

    test('a type-only change shows find, replacement, type and flags in full, and only the type has a Before', () => {
        const row = rowOf({ type: 'disabled' })
        expect(row.settings.map((s) => [s.before, s.after, s.afterFull])).toEqual([
            [null, 'in1', true], [null, 'out1', true], ['editinput', 'disabled', true], [null, 'off', true],
        ])
    })

    test('a flags-only change shows find, replacement and type in full beside the flags', () => {
        const row = rowOf({ flags: 'gi' })
        expect(row.settings.map((s) => [s.before, s.after, s.afterFull])).toEqual([
            [null, 'in1', true], [null, 'out1', true], [null, 'editinput', true], ['off', 'gi', true],
        ])
        const withFlags = owner({ customscript: [script(0), script(1, { ableFlag: true, flag: 'g' }), script(2)] })
        expect(rowOf({ flags: null }, withFlags).settings.map((s) => s.after)).toEqual(['in1', 'out1', 'editinput', 'off'])
    })

    test('the unchanged replacement links are warned of, and a changed replacement is compared with the old one', () => {
        const linked = owner({ customscript: [script(0), script(1, { out: 'x https://old.invalid/a' }), script(2)] })
        expect(proposalOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', type: 'editdisplay' }] }, linked).addedHosts).toEqual(['old.invalid'])
        expect(proposalOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', flags: 'g', out: 'x https://old.invalid/b' }] }, linked).addedHosts).toEqual([])
    })

    test('the unchanged text counts toward the shown bound', () => {
        const target = owner({ customscript: [script(0), script(1, { out: 'a'.repeat(100_000) })] })
        expect(errorOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', type: 'disabled' }] }, target)).toMatch(/Explain the change/)
    })

    test('guard: a name, find or replacement change still shows only what it changes', () => {
        expect(rowOf({ comment: 'Renamed' }).settings.map((s) => s.title)).toHaveLength(1)
        expect(rowOf({ out: 'new' }).settings).toHaveLength(1)
        expect(rowOf({ in: 'newin' }).settings).toHaveLength(1)
    })
})

describe('T-S13 the shown regex text bound', () => {
    const big = (n: number) => 'a'.repeat(n)

    test('exactly the bound is accepted and one more is refused; a delete and the Before text are not counted', () => {
        const name = 'N'
        const room = IRIS_REGEX_SHOWN_MAX - name.length
        const ok = { changes: [{ op: 'add', comment: name, in: big(room), out: '' }] }
        expect(proposalOf('customscript', ok).changes).toHaveLength(1)
        const over = { changes: [{ op: 'add', comment: name, in: big(room + 1), out: '' }] }
        expect(errorOf('customscript', over)).toBeTruthy()
        const bigScript = script(5, { in: big(60_000), out: big(30_000) })
        const target = owner({ customscript: [bigScript, script(1)] })
        expect(proposalOf('customscript', { changes: [{ op: 'delete', index: 0, name: 'S5' }] }, target).changes).toHaveLength(1)
        expect(proposalOf('customscript', { changes: [{ op: 'change', index: 0, name: 'S5', out: 'short' }] }, target).changes).toHaveLength(1)
    })

    test('one script over the bound asks to explain instead; several rows together over it ask to split, at the exact total', () => {
        const one = errorOf('customscript', { changes: [{ op: 'add', comment: 'N', in: big(IRIS_REGEX_SHOWN_MAX), out: '' }] })
        expect(one).toMatch(/Explain the change/)
        const pair = (second: number) => ({ changes: [
            { op: 'add', comment: 'N', in: big(60_000), out: '' },
            { op: 'add', comment: 'N', in: big(second), out: '' },
        ] })
        expect(proposalOf('customscript', pair(39_998)).changes).toHaveLength(2)
        expect(errorOf('customscript', pair(39_999))).toMatch(/split this suggestion/)
    })

    test('an add counts its find, replacement, flags and name; exactly the bound is accepted and one more is refused', () => {
        // name 1 + in 50,000 + out + flags 1 = the bound.
        const add = (out: number) => ({ changes: [{ op: 'add', comment: 'N', in: big(50_000), out: big(out), flags: 'g' }] })
        expect(proposalOf('customscript', add(49_998)).changes).toHaveLength(1)
        expect(errorOf('customscript', add(49_999))).toMatch(/Explain the change/)
    })

    test('a change counts what it sets, its flags and its row name, and not the text it leaves unchanged or the one it replaces', () => {
        const target = owner({ customscript: [script(1, { in: big(10), out: big(100_000) }), script(2)] })
        // The unchanged 100,000 characters of out and the replaced 100,000 characters are not shown in full.
        expect(proposalOf('customscript', { changes: [{ op: 'change', index: 0, name: 'S1', in: 'b'.repeat(10) }] }, target).changes).toHaveLength(1)
        expect(proposalOf('customscript', { changes: [{ op: 'change', index: 0, name: 'S1', out: 'short' }] }, target).changes).toHaveLength(1)
        // The row name `S2` (2) and the replacement are counted: exactly the bound is accepted.
        const change = (out: number, flags?: string) => ({ changes: [{ op: 'change', index: 1, name: 'S2', out: big(out), ...(flags === undefined ? {} : { flags }) }] })
        expect(proposalOf('customscript', change(99_998), target).changes).toHaveLength(1)
        expect(errorOf('customscript', change(99_999), target)).toMatch(/Explain the change/)
        // A flag change shows the whole script, so the flag text and the unchanged 3-character find are counted with it.
        expect(proposalOf('customscript', change(99_994, 'g'), target).changes).toHaveLength(1)
        expect(errorOf('customscript', change(99_995, 'g'), target)).toMatch(/Explain the change/)
        // The find counts as well.
        expect(errorOf('customscript', { changes: [{ op: 'change', index: 1, name: 'S2', in: big(100_000) }] }, target)).toMatch(/Explain the change/)
    })

    test('deleted scripts count nothing but their names, in the total; the names of the rows of a suggestion are counted at the exact bound', () => {
        // Nine deleted scripts of 100,000 characters each and a short add are far under the bound.
        const heavy = Array.from({ length: 9 }, (_, n) => script(n, { in: 'a', out: big(100_000) }))
        const nine = Array.from({ length: 9 }, (_, n) => ({ op: 'delete', index: n, name: `S${n}` }))
        expect(proposalOf('customscript', { changes: [...nine, { op: 'add', comment: 'N', in: big(10), out: '' }] }, owner({ customscript: heavy })).changes).toHaveLength(10)
        // Each deleted row's 200-character name is counted: 9 * 200 + the added script's name 1 + its find.
        const named = Array.from({ length: 9 }, (_, n) => script(n, { comment: `${'x'.repeat(199)}${n}` }))
        const deletes = named.map((row, index) => ({ op: 'delete', index, name: row.comment }))
        const total = (find: number) => ({ changes: [...deletes, { op: 'add', comment: 'N', in: big(find), out: '' }] })
        const room = IRIS_REGEX_SHOWN_MAX - 1 - 9 * 200
        expect(proposalOf('customscript', total(room), owner({ customscript: named })).changes).toHaveLength(10)
        expect(errorOf('customscript', total(room + 1), owner({ customscript: named }))).toMatch(/split this suggestion/)
    })

    test('a stored name is counted as the card shows it: clipped to its head and tail, not as stored', () => {
        const stored = `${'a'.repeat(100)}${'m'.repeat(4800)}${'z'.repeat(100)}`
        const target = owner({ customscript: [script(1, { comment: stored }), script(2)] })
        const header = (proposalOf('customscript', { changes: [{ op: 'delete', index: 0, name: stored }] }, target).changes[0]).row.header
        expect(header).toBe(`${'a'.repeat(100)}...${'z'.repeat(100)}`)
        const change = (out: number) => ({ changes: [{ op: 'change', index: 0, name: stored, out: big(out) }] })
        expect(proposalOf('customscript', change(IRIS_REGEX_SHOWN_MAX - header.length), target).changes).toHaveLength(1)
        expect(errorOf('customscript', change(IRIS_REGEX_SHOWN_MAX - header.length + 1), target)).toMatch(/Explain the change/)
    })

    test('an escaped character counts as its escaped length', () => {
        const room = IRIS_REGEX_SHOWN_MAX - 1
        const withBidi = { changes: [{ op: 'add', comment: 'N', in: `‮${'a'.repeat(room - 1)}`, out: '' }] }
        expect(errorOf('customscript', withBidi)).toBeTruthy()
    })
})

describe('T-S14 names and tool text', () => {
    test('noteName flattens controls and bidi, collapses space, clips and falls back', () => {
        expect(noteName('a\nb c‮d', 'fb')).toBe('a b cd')
        expect(noteName('  a   b  ', 'fb')).toBe('a b')
        expect(noteName('', 'fb')).toBe('fb')
        expect(noteName('\n‮ ', 'fb')).toBe('fb')
        const long = noteName('x'.repeat(100), 'fb')
        expect(Array.from(long)).toHaveLength(61)
        expect(long.endsWith('…')).toBe(true)
    })

    test('noteName turns every control into a space, drops the isolates and cuts by code points, never inside a pair', () => {
        expect(noteName('a\u0007b', 'fb')).toBe('a b')
        expect(noteName('a\u009Bb', 'fb')).toBe('a b')
        expect(noteName('a\u007Fb', 'fb')).toBe('a b')
        expect(noteName('a⁦b⁧c⁨d⁩e', 'fb')).toBe('abcde')
        const pair = '\u{1F600}'
        expect(noteName(`${'x'.repeat(59)}${pair}yyy`, 'fb')).toBe(`${'x'.repeat(59)}${pair}…`)
        const sixty = `${'x'.repeat(30)}${pair.repeat(30)}`
        expect(noteName(sixty, 'fb')).toBe(sixty)
    })

    test('an unnamed row is labelled with its fallback, and a stored name never breaks the label line', () => {
        const target = owner({ globalLore: [entry(0, { comment: '', key: '' }), entry(1, { comment: 'two\nlines' })] })
        const read = readLoreEntries(target, [0])
        if ('error' in read) throw new Error(read.error)
        const unnamed = (read.entries[0] as { name: string }).name
        const proposal = proposalOf('globalLore', { changes: [{ op: 'delete', index: 0, name: unnamed }, { op: 'delete', index: 1, name: 'two\nlines' }] }, target)
        expect(proposal.changes[0].label).toBe('Delete: Unnamed lore')
        expect(proposal.changes[1].label).toBe('Delete: two lines')
        const greeting = proposalOf('alternateGreetings', { changes: [{ op: 'delete', index: 1 }] })
        expect(greeting.changes[0].label).toBe('Delete: Alternative first message 2')
    })
})

describe('G3 the lorebook read', () => {
    test('it reads only the character\'s own entries, with the folder as a name and an index', () => {
        const target = owner({ localLore: [entry(9, { comment: 'secret chat lore' })] })
        const read = readLoreEntries(target, [1, 2])
        if ('error' in read) throw new Error(read.error)
        const text = JSON.stringify(read.entries)
        expect(text).not.toContain('secret chat lore')
        expect(read.entries[0]).toMatchObject({ index: 1, folder: { name: 'F', index: 0 } })
        expect(read.entries[1]).toMatchObject({ index: 2 })
    })

    test('only globalLore of the character is read: no lore of the character or of a chat, even at the index past the end', () => {
        const target = owner({ localLore: [entry(9, { comment: 'character local' })], chats: [{ id: 'chat1', name: 'c', message: [], localLore: [entry(8, { comment: 'chat local' })] }] })
        const past = (target.globalLore as unknown[]).length
        expect(readLoreEntries(target, [past])).toMatchObject({ ok: false })
        expect(readLoreEntries(target, [past + 1])).toMatchObject({ ok: false })
    })

    test('two folders of one name are told apart by their index, and an index out of range is refused', () => {
        const twoFolders = [
            { ...entry(0), mode: 'folder', key: 'folder:a', comment: 'F' },
            entry(1, { folder: 'folder:a' }),
            { ...entry(2), mode: 'folder', key: 'folder:b', comment: 'F' },
            entry(3, { folder: 'folder:b' }),
        ]
        const read = readLoreEntries(owner({ globalLore: twoFolders }), [1, 3])
        if ('error' in read) throw new Error(read.error)
        expect(read.entries.map((row) => (row as { folder: { index: number } }).folder.index)).toEqual([0, 2])
        expect(readLoreEntries(owner(), [99])).toMatchObject({ ok: false })
    })
})

describe('the list tools over the real proposal module', () => {
    const subjectOf = (target: character): RunSubject => ({ resolve: () => ({ owner: target }) }) as unknown as RunSubject

    function run(name: string, args: unknown, target: character = owner(), sink: ((proposal: unknown) => boolean) | null = () => true) {
        const toolLoop = {} as ToolLoopState
        const delivered: unknown[] = []
        if (sink !== null) registerIrisProposalSink(toolLoop, (proposal) => { delivered.push(proposal); return sink(proposal) })
        registerIrisTarget(toolLoop, irisTargetFromSubject(subjectOf(target)))
        const result = callIrisListTool(name, args, { subject: subjectOf(target), toolLoop })
        return { delivered, text: result.then((parts) => parts.map((part) => ('text' in part ? part.text : '')).join('\n')) }
    }

    test('a refused suggestion answers Error and never reaches the sink; a valid one reaches it once', async () => {
        const eleven = run('iris-propose-lorebook-edit', { changes: Array.from({ length: 11 }, () => ({ op: 'delete', index: 2, name: 'E2' })) })
        expect(await eleven.text).toMatch(/^Error: .*at most 10/)
        const regex = run('iris-propose-regex-edit', { changes: [{ op: 'add', comment: 'n', in: '(' }] })
        expect(await regex.text).toMatch(/^Error: .*does not compile/)
        const stale = run('iris-propose-lorebook-edit', { changes: [{ op: 'delete', index: 2, name: 'Wrong' }] })
        expect(await stale.text).toMatch(/^Error: .*Read the entries again/)
        expect([eleven, regex, stale].map((call) => call.delivered.length)).toEqual([0, 0, 0])
        const ok = run('iris-propose-greeting-edit', { changes: [{ op: 'add', text: 'G3' }] })
        expect(await ok.text).toMatch(/^Shown to the user as a suggestion card for "Alice"/)
        expect(ok.delivered).toHaveLength(1)
        const none = run('iris-propose-greeting-edit', { changes: [{ op: 'add', text: 'G3' }] }, owner(), null)
        expect(await none.text).toMatch(/^Error: suggestions are not available/)
    })

    test('a group is neither read nor changed, and the read is of 1 to 20 whole indexes of the open character only', async () => {
        const group = { ...owner(), type: 'group' } as unknown as character
        expect(await run('iris-read-lorebook-entries', { indexes: [0] }, group).text).toMatch(/^Error: .*not a character that can be read/)
        expect(await run('iris-propose-lorebook-edit', { changes: [{ op: 'add', comment: 'n' }] }, group).text).toMatch(/^Error: .*not a character that can be changed/)
        const big = owner({ globalLore: Array.from({ length: 25 }, (_, n) => entry(n)) })
        const indexes = (count: number) => Array.from({ length: count }, (_, n) => n)
        expect(JSON.parse(await run('iris-read-lorebook-entries', { indexes: indexes(20) }, big).text).entries).toHaveLength(20)
        expect(await run('iris-read-lorebook-entries', { indexes: indexes(21) }, big).text).toMatch(/^Error: "indexes" must be a list of 1 to 20/)
        expect(await run('iris-read-lorebook-entries', { indexes: [] }, big).text).toMatch(/^Error: "indexes" must be a list of 1 to 20/)
        expect(await run('iris-read-lorebook-entries', { indexes: [1.5] }, big).text).toMatch(/^Error: "indexes" must be a list of 1 to 20/)
        expect(await run('iris-read-lorebook-entries', { id: 'cha-other', indexes: [0] }, big).text).toMatch(/^Error: Iris reads only the open character/)
    })
})

// ---------------------------------------------------------------- folders

type Row = Record<string, unknown>

/** Builds a row with one of the stock builders and puts it in the list as the store would. */
function made(rows: Row[], op: LoreOp): Row {
    const reader: LiveReader = { field: () => ({ had: false }), greetings: () => null, fmIndex: () => null, objList: (name) => (name === 'lore' ? rows : null) }
    const built = op.build('d', reader)
    if (built.ok === false) throw new Error('the stock builder refused')
    const insert = built.drafts[0]
    if (insert.op !== 'objInsert') throw new Error('not an insert')
    rows.splice(insert.index, 0, insert.entry as Row)
    return insert.entry as Row
}

/** A folder as `loreAddFolder` writes it, named in place as a rename does, and nested as `planMove` nests (the container last). */
function pfolder(rows: Row[], name: string, parent: string | null = null): Row {
    const row = made(rows, loreAddFolder({ newId: () => 'unused', newFolderKey: () => `k-${rows.length}` }))
    row.comment = name
    if (parent !== null) row.folder = parent
    return row
}

/** An entry as `loreAddEntry` writes it, filled in place. */
function pentry(rows: Row[], name: string, container: string | null, id: string | null = `id-${name}`): Row {
    const row = made(rows, loreAddEntry(container, { newId: () => id ?? `tmp-${name}`, newFolderKey: () => 'unused' }))
    row.comment = name
    row.content = `content-${name}`
    if (id === null) delete row.id
    return row
}

/** Top (named) holds U (unnamed, nested) and e1; V is unnamed at the top level and holds e3; T is a top-level entry. */
function folderOwner(): { target: character, rows: Row[], keys: { top: string, nested: string, unnamed: string }, at: (name: string) => number } {
    const rows: Row[] = []
    const top = pfolder(rows, 'Top')
    const nested = pfolder(rows, '', top.key as string)
    pentry(rows, 'e1', top.key as string)
    pentry(rows, 'e2', nested.key as string)
    const unnamed = pfolder(rows, '')
    pentry(rows, 'e3', unnamed.key as string)
    pentry(rows, 'T', null)
    const at = (name: string): number => rows.findIndex((row) => row.comment === name)
    return { target: owner({ globalLore: rows }), rows, keys: { top: top.key as string, nested: nested.key as string, unnamed: unnamed.key as string }, at }
}

const folderIndex = (rows: Row[], key: string): number => rows.findIndex((row) => row.key === key)

describe('S-F1 parsing the folder arguments', () => {
    const base = folderOwner

    test('S-F1 a forward, unknown, duplicate, misplaced or malformed ref is refused', () => {
        const { target, at } = base()
        const move = { op: 'move', index: at('T'), name: 'T', folder: 'n' }
        expect(errorOf('globalLore', { changes: [move, { op: 'addFolder', ref: 'n', comment: 'N' }] }, target)).toMatch(/"folder" "n" is not the "ref" of an earlier addFolder/)
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', ref: 'n', comment: 'N' }, { ...move, folder: 'zz' }] }, target)).toMatch(/"zz" is not the "ref"/)
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', ref: 'n' }, { op: 'addFolder', ref: 'n' }] }, target)).toMatch(/already the ref of an earlier addFolder/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', ref: 'n', comment: 'x' }] }, target)).toMatch(/"ref" is only for addFolder/)
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', ref: 'a b' }] }, target)).toMatch(/"ref" must be 1 to 40/)
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', ref: 'x'.repeat(41) }] }, target)).toMatch(/"ref" must be 1 to 40/)
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', ref: `${LORE_FOLDER_KEY}x` }] }, target)).toMatch(/"ref" must be 1 to 40/)
        // A folder cannot be its own destination, because its ref is not known to its own change.
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', ref: 'n', folder: 'n' }] }, target)).toMatch(/"n" is not the "ref"/)
    })

    test('S-F1 a created ref resolves to the change that created it', () => {
        const { target, at } = base()
        const proposal = proposalOf('globalLore', { changes: [
            { op: 'addFolder', ref: 'a', comment: 'A' },
            { op: 'addFolder', ref: 'b', comment: 'B', folder: 'a' },
            { op: 'add', comment: 'x', folder: 'a' },
            { op: 'move', index: at('T'), name: 'T', folder: 'b' },
        ] }, target)
        if (proposal.list !== 'globalLore') throw new Error('list')
        const [first, second, third, fourth] = proposal.changes
        expect(first).toMatchObject({ op: 'addFolder', ref: 'a', into: { kind: 'top' } })
        expect(second).toMatchObject({ op: 'addFolder', ref: 'b', into: { kind: 'created', change: 0 } })
        expect(third).toMatchObject({ op: 'add', into: { kind: 'created', change: 0 } })
        expect(fourth).toMatchObject({ op: 'move', into: { kind: 'created', change: 1 } })
    })

    test('S-F1 folder is for add, addFolder and move only, and an addFolder takes only comment, ref and folder', () => {
        const { target, at } = base()
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: at('T'), name: 'T', content: 'x', folder: null }] }, target)).toMatch(/"folder" is only for add, addFolder and move/)
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: at('T'), name: 'T', folder: null }] }, target)).toMatch(/"folder" is only for add, addFolder and move/)
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', keys: ['x'] }] }, target)).toMatch(/takes only "comment", "ref" and "folder"/)
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', content: 'x' }] }, target)).toMatch(/takes only/)
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', index: 1 }] }, target)).toMatch(/no "index"/)
        expect(errorOf('globalLore', { changes: [{ op: 'addFolder', name: 'x' }] }, target)).toMatch(/no "name"/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'x', folder: 1.5 }] }, target)).toMatch(/"folder" must be a whole number/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'x', folder: true }] }, target)).toMatch(/"folder" must be a whole number/)
        expect(errorOf('customscript', { changes: [{ op: 'addFolder' }] })).toMatch(/must be one of add, change, delete, move/)
        expect(errorOf('customscript', { changes: [{ op: 'add', in: 'a', folder: 1 }] })).toMatch(/"folder" cannot be set here/)
    })

    test('S-F1 a destination that is not a folder, is out of range or is deleted by this card is refused; a folder is accepted', () => {
        const { target, at, rows, keys } = folderOwner()
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'x', folder: at('T') }] }, target)).toMatch(/not a folder Iris can address/)
        expect(errorOf('globalLore', { changes: [{ op: 'add', comment: 'x', folder: 99 }] }, target)).toMatch(/not in the list/)
        const empty = owner({ globalLore: (() => { const r: Row[] = []; pfolder(r, 'E'); return r })() })
        expect(errorOf('globalLore', { changes: [{ op: 'delete', index: 0, name: 'E' }, { op: 'add', comment: 'x', folder: 0 }] }, empty)).toMatch(/a folder this suggestion deletes/)
        const ok = proposalOf('globalLore', { changes: [{ op: 'add', comment: 'x', folder: folderIndex(rows, keys.top) }] }, target)
        expect(ok.changes).toHaveLength(1)
    })

    test('P-F13 a before row that is not shown in the destination is refused with its own message', () => {
        const { target, at, rows, keys } = folderOwner()
        const text = errorOf('globalLore', { changes: [{ op: 'move', index: at('e1'), name: 'e1', before: at('T'), folder: folderIndex(rows, keys.top) }] }, target)
        expect(text).toMatch(/not shown in the destination/)
    })
})

const LORE_FOLDER_KEY = '\uf000folder:'

describe('S-F2 folder targets', () => {
    test('S-F2 change(comment) renames, any other setting is refused, and the same name is refused', () => {
        const { target, at } = folderOwner()
        const proposal = proposalOf('globalLore', { changes: [{ op: 'change', index: at('Top'), name: 'Top', comment: 'Renamed' }] }, target)
        if (proposal.list !== 'globalLore') throw new Error('list')
        expect(proposal.changes[0]).toMatchObject({ op: 'renameFolder', name: 'Renamed', before: { had: true, value: 'Top' }, label: 'Rename folder: Top' })
        expect(proposal.changes[0].row).toMatchObject({ op: 'change', name: 'Top', folder: true })
        expect(proposal.changes[0].row.settings).toHaveLength(1)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: at('Top'), name: 'Top', content: 'x' }] }, target)).toMatch(/can only be renamed/)
        expect(errorOf('globalLore', { changes: [{ op: 'change', index: at('Top'), name: 'Top', comment: 'Top' }] }, target)).toMatch(/already holds/)
    })

    test('S-F2 a non-empty delete is refused with the counts, an empty one is accepted', () => {
        const { target, at } = folderOwner()
        const refused = errorOf('globalLore', { changes: [{ op: 'delete', index: at('Top'), name: 'Top' }] }, target)
        expect(refused).toMatch(/still holds 2 entries and 1 folder after/)
        const lone: Row[] = []
        pfolder(lone, 'Lone')
        const accepted = proposalOf('globalLore', { changes: [{ op: 'delete', index: 0, name: 'Lone' }] }, owner({ globalLore: lone }))
        expect(accepted.changes[0]).toMatchObject({ op: 'deleteFolder' })
    })

    test('S-F2 a folder that shares its key with another is refused without quoting the key', () => {
        const rows: Row[] = []
        const first = pfolder(rows, 'One')
        const second = pfolder(rows, 'Two')
        second.key = first.key
        const target = owner({ globalLore: rows })
        for (const args of [
            { op: 'delete', index: 0, name: 'One' },
            { op: 'change', index: 1, name: 'Two', comment: 'x' },
            { op: 'add', comment: 'x', folder: 0 },
        ]) {
            const text = errorOf('globalLore', { changes: [args] }, target)
            expect(text).toMatch(/shares its internal key/)
            expect(text).not.toContain(first.key as string)
        }
    })
})

describe('S-F3 no folder key leaves Iris', () => {
    test('S-F3 the proposal holds no drawn key, and labels, rows and refusals hold no folder key', () => {
        const { target, rows, at, keys } = folderOwner()
        const created = proposalOf('globalLore', { changes: [{ op: 'addFolder', ref: 'n', comment: 'New' }, { op: 'add', comment: 'x', folder: 'n' }] }, target)
        expect(JSON.stringify(created)).not.toContain('\uf000')

        const lone: Row[] = []
        const hollow = pfolder(lone, '')
        const hollowKey = hollow.key as string
        const withHollow = owner({ globalLore: lone })
        const proposals = [
            proposalOf('globalLore', { changes: [{ op: 'addFolder', comment: 'Named' }, { op: 'addFolder', comment: '' }] }, target),
            proposalOf('globalLore', { changes: [{ op: 'change', index: at('Top'), name: 'Top', comment: 'Renamed' }] }, target),
            proposalOf('globalLore', { changes: [{ op: 'move', index: folderIndex(rows, keys.nested), name: loreReadName(rows[folderIndex(rows, keys.nested)]) as string, folder: null }] }, target),
            proposalOf('globalLore', { changes: [{ op: 'delete', index: 0, name: loreReadName(lone[0]) as string }] }, withHollow),
            proposalOf('globalLore', { changes: [{ op: 'change', index: 0, name: loreReadName(lone[0]) as string, comment: 'Now named' }] }, withHollow),
        ]
        for (const proposal of proposals) {
            if (proposal.list !== 'globalLore') throw new Error('list')
            const shown = JSON.stringify(proposal.changes.map((change) => [change.label, change.row]))
            for (const key of [keys.top, keys.nested, keys.unnamed, hollowKey]) expect(shown).not.toContain(key)
            expect(shown).not.toContain('\uf000')
        }
        const labels = proposals.flatMap((proposal) => proposal.changes.map((change) => change.label))
        expect(labels).toEqual([
            'Create folder: Named', 'Create folder: Unnamed folder', 'Rename folder: Top', 'Move folder: Unnamed folder', 'Delete folder: Unnamed folder', 'Rename folder: Unnamed folder',
        ])
        const deleted = proposals[3]
        if (deleted.list !== 'globalLore') throw new Error('list')
        expect(deleted.changes[0].row).toMatchObject({ op: 'delete', name: '', header: 'Unnamed folder', settings: [], folder: true })

        const refusals = [
            errorOf('globalLore', { changes: [{ op: 'delete', index: at('Top'), name: 'Top' }] }, target),
            errorOf('globalLore', { changes: [{ op: 'move', index: at('e1'), name: 'e1', before: at('T'), folder: folderIndex(rows, keys.top) }] }, target),
            errorOf('globalLore', { changes: [{ op: 'move', index: at('Top'), name: 'Top', folder: folderIndex(rows, keys.nested) }] }, target),
        ]
        for (const text of refusals) {
            for (const key of [keys.top, keys.nested, keys.unnamed]) expect(text).not.toContain(key)
            expect(text).not.toContain('\uf000')
        }
    })
})

describe('the lorebook read of folders', () => {
    const readAll = (target: character): { text: string, entries: Record<string, unknown>[] } => {
        const count = (target.globalLore as unknown[]).length
        const read = readLoreEntries(target, Array.from({ length: Math.min(count, 20) }, (_, n) => n))
        if ('error' in read) throw new Error(read.error)
        return { text: JSON.stringify(read.entries), entries: read.entries as Record<string, unknown>[] }
    }

    test('R1a the read of a folder row shows no key: named, unnamed, nested', () => {
        // Regression reproducer: a folder row returned its key as its only activation key.
        const { target, keys } = folderOwner()
        const { text, entries } = readAll(target)
        for (const key of [keys.top, keys.nested, keys.unnamed]) expect(text).not.toContain(key)
        expect(text).not.toContain('\uf000')
        for (const row of entries.filter((entry) => entry.kind === 'folder')) {
            expect(row).not.toHaveProperty('keys')
            expect(row).not.toHaveProperty('secondaryKeys')
            expect(row).not.toHaveProperty('content')
        }
    })

    test('R1b a parent folder is named by its read name, never its key', () => {
        // Regression reproducer: the parent of an entry in an unnamed folder was named by the folder's key.
        const { target, rows, at } = folderOwner()
        const { text, entries } = readAll(target)
        const parentOf = (name: string): { name: string, index: number } => (entries[at(name)] as { folder: { name: string, index: number } }).folder
        const unnamedTop = rows.findIndex((row) => row.mode === 'folder' && row.comment === '' && row.folder === undefined)
        expect(parentOf('e3')).toEqual({ name: loreReadName(rows[unnamedTop]), index: unnamedTop })
        expect(parentOf('e3').name).toMatch(/^Unnamed /)
        const nestedAt = rows.findIndex((row) => row.mode === 'folder' && row.comment === '' && row.folder !== undefined)
        expect(parentOf('e2')).toEqual({ name: loreReadName(rows[nestedAt]), index: nestedAt })
        expect(parentOf('e1')).toEqual({ name: 'Top', index: at('Top') })
        expect(text).not.toContain('\uf000')
    })

    test('R2 a folder read shows contents, members and its parent', () => {
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        const g = pfolder(rows, 'G', f.key as string)
        pentry(rows, 'deep', g.key as string)
        for (let n = 0; n < 59; n++) pentry(rows, `m${n}`, f.key as string)
        const target = owner({ globalLore: rows })
        const read = readLoreEntries(target, [0, 1])
        if ('error' in read) throw new Error(read.error)
        const [top, nested] = read.entries as { contents: object, members: { index: number, name: string, kind: string }[], moreMembers: number, folder: unknown, kind: string }[]
        expect(top.kind).toBe('folder')
        expect(top.contents).toEqual({ entries: 60, folders: 1 })
        expect(top.members).toHaveLength(50)
        expect(top.moreMembers).toBe(10)
        expect(top.members[0]).toEqual({ index: 1, name: 'G', kind: 'folder' })
        expect(top.folder).toBeNull()
        expect(nested.contents).toEqual({ entries: 1, folders: 0 })
        expect(nested.members).toEqual([{ index: 2, name: 'deep', kind: 'entry' }])
        expect(nested.folder).toEqual({ name: 'F', index: 0 })
    })
})
