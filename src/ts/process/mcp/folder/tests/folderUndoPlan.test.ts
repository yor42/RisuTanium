/**
 * The pure planner of the folder undo journal: the index codec, ids, liveness, scope, classification, planning and the cap,
 * trim and sweep selectors. No I/O. A file state is `'absent'` or a hash; hashes here are short labels, which the planner
 * treats as opaque.
 */
import { describe, expect, test } from 'vitest'
import {
    classifyFolderUndo, compareUtf8, decodeIndex, effectsOf, encodeIndex, FOLDER_UNDO_BLOB_MAX, FOLDER_UNDO_CAPS, idTime, liveEffects,
    newEntryId, olderGoneRuns, planFolderUndo, replyScope, selectCaps, selectSweep, selectTrim, selectWorkspaceCaps, stepScope,
    ownsEntry, type FolderUndoEntry, type FolderUndoOwner, type Observed, type PlanStep,
} from '../folderUndoPlan'

const DAY = 24 * 60 * 60 * 1000
let serial = 0

/** A workspace entry of workspace `w`, or a grant entry (`ws` null) when `owner` is given. */
function entry(over: Partial<Omit<FolderUndoEntry, 'ws' | 'owner'>> & { ws?: string, owner?: FolderUndoOwner } & Pick<FolderUndoEntry, 'id' | 'op' | 'rel'>): FolderUndoEntry {
    serial++
    const { ws, owner, ...rest } = over
    return {
        at: 1000 + serial, state: 'done', run: 'r1', conv: 'c1', ...(owner === undefined ? { ws: ws ?? 'w' } : { ws: null, owner }), rootKey: 'k', preKey: null,
        preHash: over.op === 'create' ? 'absent' : 'H0', postHash: over.op === 'delete' ? 'absent' : 'H1', mode: null, tmp: null, size: 0,
        ...rest,
    }
}

function indexBytes(value: unknown): Uint8Array {
    return new TextEncoder().encode(JSON.stringify(value))
}

const file = (hash: string, size = 1): Observed => ({ kind: 'file', hash, size, mode: null })

describe('the index codec (MC-350)', () => {
    const good = entry({ id: 'a-1', op: 'replace', rel: 'a.md', preKey: 'consent/folder-undo/p-a-1', undoOf: ['x'] })

    test('a v1 index round trips', () => {
        const decoded = decodeIndex(encodeIndex([good]))
        expect(decoded).toEqual({ kind: 'ok', index: { v: 1, entries: [good] } })
    })

    test.each([
        ['bytes that are not JSON', new Uint8Array([0xff, 0xfe, 0x00])],
        ['an array', indexBytes([])],
        ['v 0', indexBytes({ v: 0, entries: [] })],
        ['entries missing', indexBytes({ v: 1 })],
        ['an extra top key', indexBytes({ v: 1, entries: [], more: 1 })],
        ['an unknown op', indexBytes({ v: 1, entries: [{ ...good, op: 'copy' }] })],
        ['an unknown state', indexBytes({ v: 1, entries: [{ ...good, state: 'half' }] })],
        ['an unknown entry key', indexBytes({ v: 1, entries: [{ ...good, extra: 1 }] })],
        ['a missing required field', indexBytes({ v: 1, entries: [{ ...good, ws: undefined }] })],
        ['a wrong field type', indexBytes({ v: 1, entries: [{ ...good, size: '3' }] })],
        ['a move without its destination', indexBytes({ v: 1, entries: [{ ...good, op: 'move' }] })],
        ['a destination on a replace', indexBytes({ v: 1, entries: [{ ...good, to: 'b.md' }] })],
        ['a duplicate id', indexBytes({ v: 1, entries: [good, good] })],
        ['one bad entry among good ones (never dropped)', indexBytes({ v: 1, entries: [good, { ...good, id: 'a-2', mode: 'x' }] })],
    ])('%s is unreadable as a whole', (_name, bytes) => {
        expect(decodeIndex(bytes)).toEqual({ kind: 'unreadable' })
    })

    test('a newer version is `newer`, whatever it holds', () => {
        expect(decodeIndex(indexBytes({ v: 3, entries: [{ strange: true }] }))).toEqual({ kind: 'newer' })
    })
})

describe('the index codec v2 (MC-13510, MC-350)', () => {
    const sub = { kind: 'assistant' as const, id: 'a1' }
    const workspace = entry({ id: 'w-1', op: 'replace', rel: 'a.md' })
    const grant = entry({ id: 'g-1', op: 'replace', rel: 'a.md', owner: { kind: 'grant', sub } })
    // Hand-encoded, as a v2 writer lays the keys out; never produced by this build's encoder.
    const grantJson = {
        id: 'g-1', at: 1, state: 'done', run: 'r1', conv: 'c1', ws: null, owner: { kind: 'grant', sub }, rootKey: 'k', op: 'replace',
        rel: 'a.md', preKey: null, preHash: 'H0', postHash: 'H1', mode: null, tmp: null, size: 0,
    }

    test('a v2 grant entry decodes with its owner and a null ws', () => {
        const decoded = decodeIndex(indexBytes({ v: 2, entries: [grantJson] }))
        expect(decoded).toEqual({ kind: 'ok', index: { v: 2, entries: [{ ...grantJson }] } })
    })

    test('a v2 file without a grant entry decodes ok, with its workspace entries', () => {
        expect(decodeIndex(indexBytes({ v: 2, entries: [workspace] }))).toEqual({ kind: 'ok', index: { v: 2, entries: [workspace] } })
    })

    test.each([
        ['an owner on a v1 entry', indexBytes({ v: 1, entries: [grantJson] })],
        ['a null ws on a v1 entry', indexBytes({ v: 1, entries: [{ ...grantJson, owner: undefined }] })],
        ['an owner beside a string ws', indexBytes({ v: 2, entries: [{ ...grantJson, ws: 'w' }] })],
        ['a null ws without an owner', indexBytes({ v: 2, entries: [{ ...grantJson, owner: undefined }] })],
        ['an owner of another kind', indexBytes({ v: 2, entries: [{ ...grantJson, owner: { kind: 'workspace', sub } }] })],
        ['an owner subject of an unknown kind', indexBytes({ v: 2, entries: [{ ...grantJson, owner: { kind: 'grant', sub: { kind: 'user', id: 'a1' } } }] })],
        ['an owner subject with an empty id', indexBytes({ v: 2, entries: [{ ...grantJson, owner: { kind: 'grant', sub: { kind: 'assistant', id: '' } } }] })],
        ['an extra owner key', indexBytes({ v: 2, entries: [{ ...grantJson, owner: { kind: 'grant', sub, extra: 1 } }] })],
        ['an extra subject key', indexBytes({ v: 2, entries: [{ ...grantJson, owner: { kind: 'grant', sub: { ...sub, extra: 1 } } }] })],
        ['an unknown entry key', indexBytes({ v: 2, entries: [{ ...grantJson, extra: 1 }] })],
        ['an extra top key', indexBytes({ v: 2, entries: [], more: 1 })],
    ])('%s is unreadable as a whole', (_name, bytes) => {
        expect(decodeIndex(bytes)).toEqual({ kind: 'unreadable' })
    })

    test('the version is chosen from the entries: v2 with any grant entry, whatever its place, else v1', () => {
        const versionOf = (entries: FolderUndoEntry[]) => (JSON.parse(new TextDecoder().decode(encodeIndex(entries))) as { v: number }).v
        expect(versionOf([])).toBe(1)
        expect(versionOf([workspace])).toBe(1)
        expect(versionOf([grant])).toBe(2)
        expect(versionOf([grant, workspace])).toBe(2)
        expect(versionOf([workspace, grant])).toBe(2)
    })

    test('a v2 index round trips with its owner', () => {
        const decoded = decodeIndex(encodeIndex([workspace, grant]))
        expect(decoded).toEqual({ kind: 'ok', index: { v: 2, entries: [workspace, grant] } })
        const again = decoded.kind === 'ok' ? decodeIndex(encodeIndex(decoded.index.entries)) : null
        expect(again).toEqual(decoded)
    })

    test('ownsEntry: a workspace id never owns a grant entry; a grant owner matches its subject only', () => {
        expect(ownsEntry(workspace, 'w')).toBe(true)
        expect(ownsEntry(workspace, 'x')).toBe(false)
        expect(ownsEntry(grant, 'w')).toBe(false)
        expect(ownsEntry(grant, { kind: 'grant', sub })).toBe(true)
        expect(ownsEntry(grant, { kind: 'grant', sub: { kind: 'utility-task', id: 'a1' } })).toBe(false)
        expect(ownsEntry(grant, { kind: 'grant', sub: { kind: 'assistant', id: 'a2' } })).toBe(false)
        expect(ownsEntry(workspace, { kind: 'grant', sub })).toBe(false)
    })
})

describe('ids', () => {
    test('an id carries its creation time', () => {
        const id = newEntryId(1_700_000_000_000, '0123456789abcdef')
        expect(id).toBe(`${(1_700_000_000_000).toString(36)}-0123456789abcdef`)
        expect(idTime(id)).toBe(1_700_000_000_000)
    })

    test('an id whose time does not parse reads as unknown', () => {
        expect(idTime('--x')).toBeNull()
        expect(idTime('zz zz-1')).toBeNull()
    })
})

describe('effects and liveness', () => {
    test('effectsOf: one effect for create, replace and delete, two for a move, none for a mark', () => {
        expect(effectsOf(entry({ id: 'c', op: 'create', rel: 'n.md' })).map((e) => [e.path, e.before, e.after])).toEqual([['n.md', 'absent', 'H1']])
        expect(effectsOf(entry({ id: 'r', op: 'replace', rel: 'a.md' })).map((e) => [e.path, e.before, e.after])).toEqual([['a.md', 'H0', 'H1']])
        expect(effectsOf(entry({ id: 'd', op: 'delete', rel: 'a.md' })).map((e) => [e.path, e.before, e.after])).toEqual([['a.md', 'H0', 'absent']])
        expect(effectsOf(entry({ id: 'm', op: 'move', rel: 'a.md', to: 'b.md', postHash: 'H0' })).map((e) => [e.path, e.before, e.after]))
            .toEqual([['a.md', 'H0', 'absent'], ['b.md', 'absent', 'H0']])
        expect(effectsOf(entry({ id: 'k', op: 'mark', rel: 'a.md', undoOf: ['r'] }))).toEqual([])
    })

    test('an undo entry reverses its steps; a pending one counts the same way (E5)', () => {
        const step = entry({ id: 's1', op: 'replace', rel: 'a.md' })
        const undo = entry({ id: 'u1', op: 'replace', rel: 'a.md', preHash: 'H1', postHash: 'H0', undoOf: ['s1'], run: 'u-1', state: 'pending' })
        const live = liveEffects([step, undo])
        expect(live.has('s1')).toBe(false)
        expect(live.has('u1')).toBe(true)
    })

    test('undoing the undo makes the steps live again (redo)', () => {
        const step = entry({ id: 's1', op: 'replace', rel: 'a.md' })
        const undo = entry({ id: 'u1', op: 'replace', rel: 'a.md', preHash: 'H1', postHash: 'H0', undoOf: ['s1'], run: 'u-1' })
        const redo = entry({ id: 'u2', op: 'replace', rel: 'a.md', preHash: 'H0', postHash: 'H1', undoOf: ['u1'], run: 'u-2' })
        const live = liveEffects([step, undo, redo])
        expect([...live.keys()].sort()).toEqual(['s1', 'u2'])
    })

    test('a mark reverses and is never reversed', () => {
        const step = entry({ id: 's1', op: 'create', rel: 'c.md' })
        const mark = entry({ id: 'k1', op: 'mark', rel: 'c.md', undoOf: ['s1'], run: 'u-1' })
        expect([...liveEffects([step, mark]).keys()]).toEqual([])
    })

    test('a move is reversed per path: its other effect stays live', () => {
        const move = entry({ id: 'm1', op: 'move', rel: 'a.md', to: 'b.md', postHash: 'H0' })
        const undoA = entry({ id: 'u1', op: 'create', rel: 'a.md', preHash: 'absent', postHash: 'H0', undoOf: ['m1'], run: 'u-1' })
        const live = liveEffects([move, undoA])
        expect(live.get('m1')?.map((e) => e.path)).toEqual(['b.md'])
    })
})

describe('scopes', () => {
    test('a reply scope holds the run\'s visible done entries with a live effect, newest first, only live effects', () => {
        const entries = [
            entry({ id: 's1', op: 'replace', rel: 'a.md' }),
            entry({ id: 's2', op: 'create', rel: 'b.md' }),
            entry({ id: 'o1', op: 'create', rel: 'o.md', run: 'other' }),
            entry({ id: 'p1', op: 'create', rel: 'p.md', state: 'pending' }),
            entry({ id: 'x1', op: 'create', rel: 'x.md', ws: 'elsewhere' }),
            entry({ id: 'k1', op: 'create', rel: 'k.md', rootKey: 'other' }),
        ]
        expect(replyScope(entries, 'w', 'k', 'r1').steps.map((s) => s.id)).toEqual(['s2', 's1'])
    })

    test('a step scope lists the newer live same-run steps on its paths as extras', () => {
        const entries = [
            entry({ id: 's1', op: 'replace', rel: 'a.md', preHash: 'H0', postHash: 'H1' }),
            entry({ id: 's2', op: 'replace', rel: 'a.md', preHash: 'H1', postHash: 'H2' }),
            entry({ id: 's3', op: 'replace', rel: 'a.md', preHash: 'H2', postHash: 'H3', run: 'other' }),
            entry({ id: 's4', op: 'replace', rel: 'b.md', preHash: 'H0', postHash: 'H1' }),
        ]
        const scope = stepScope(entries, 's1')
        expect(scope.steps.map((s) => s.id)).toEqual(['s1'])
        expect(scope.extras).toEqual([{ path: 'a.md', id: 's2' }])
    })

    test('a reply scope with a grant owner holds that subject\'s entries at the folder; a workspace id never selects grant entries', () => {
        const mine = { kind: 'grant' as const, sub: { kind: 'assistant' as const, id: 'a1' } }
        const entries = [
            entry({ id: 'g1', op: 'create', rel: 'a.md', owner: mine }),
            entry({ id: 'g2', op: 'create', rel: 'b.md', owner: { kind: 'grant', sub: { kind: 'assistant', id: 'a2' } } }),
            entry({ id: 'g3', op: 'create', rel: 'c.md', owner: mine, rootKey: 'other' }),
            entry({ id: 'w1', op: 'create', rel: 'd.md' }),
        ]
        expect(replyScope(entries, mine, 'k', 'r1').steps.map((s) => s.id)).toEqual(['g1'])
        expect(replyScope(entries, 'w', 'k', 'r1').steps.map((s) => s.id)).toEqual(['w1'])
    })

    test('a step scope never lists a newer step of another folder on the same path as an extra', () => {
        const entries = [
            entry({ id: 's1', op: 'replace', rel: 'a.md', preHash: 'H0', postHash: 'H1', rootKey: 'k1' }),
            entry({ id: 's2', op: 'replace', rel: 'a.md', preHash: 'H0', postHash: 'H5', rootKey: 'k2' }),
        ]
        expect(stepScope(entries, 's1').extras).toEqual([])
    })

    test('a step with no live effect has an empty scope', () => {
        const entries = [
            entry({ id: 's1', op: 'create', rel: 'a.md' }),
            entry({ id: 'k1', op: 'mark', rel: 'a.md', undoOf: ['s1'] }),
        ]
        expect(stepScope(entries, 's1').steps).toEqual([])
    })
})

describe('classification and planning', () => {
    const blobs = new Set(['b1', 'b2', 'b3'])
    const blobOk = (key: string) => blobs.has(key)
    const edit = (id: string, before: string, after: string, blobKey: string | null, path = 'a.md'): PlanStep => ({
        id, effects: [{ id, path, before, after, blobKey, mode: null }],
    })

    test('an edit chain: all ok, one replace to the oldest before, undoOf lists both steps oldest first', () => {
        const steps = [edit('s2', 'H1', 'H2', 'b2'), edit('s1', 'H0', 'H1', 'b1')]
        const observed = new Map([['a.md', file('H2')]])
        const classified = classifyFolderUndo(steps, observed, blobOk, 'all')
        expect(classified.map((c) => c.status)).toEqual(['ok', 'ok'])
        const plan = planFolderUndo(classified, observed)
        expect(plan.actions).toMatchObject([{ kind: 'replace', rel: 'a.md', expect: 'H2', target: 'H0', targetKey: 'b1', undoOf: ['s1', 's2'] }])
        expect(plan.total).toBe(1)
    })

    test('an external edit makes the older step conflict; restore anyway replaces the observed content', () => {
        const steps = [edit('s2', 'H1', 'H2', 'b2'), edit('s1', 'H0', 'H1', 'b1')]
        const observed = new Map([['a.md', file('H3')]])
        expect(classifyFolderUndo(steps, observed, blobOk, 'all').map((c) => c.status)).toEqual(['conflict', 'ok'])
        const anyway = planFolderUndo(classifyFolderUndo(steps, observed, blobOk, 'restore-anyway'), observed)
        expect(anyway.actions).toMatchObject([{ kind: 'replace', expect: 'H3', target: 'H0', targetKey: 'b1' }])
    })

    test('skip: the conflicting step and every older step on its paths are skipped and nothing is written', () => {
        const steps = [edit('s2', 'H1', 'H2', 'b2'), edit('s1', 'H0', 'H1', 'b1')]
        const observed = new Map([['a.md', file('H3')]])
        const classified = classifyFolderUndo(steps, observed, blobOk, 'skip')
        expect(classified.map((c) => [c.status, c.executes])).toEqual([['conflict', false], ['chained', false]])
        const plan = planFolderUndo(classified, observed)
        expect(plan.actions).toEqual([])
        expect(plan.skipped).toEqual([{ rel: 'a.md', reason: 'chained' }])
    })

    test('a step that is ok stays executed under skip while the older one is skipped (interior break)', () => {
        const steps = [edit('s2', 'H5', 'H6', 'b2'), edit('s1', 'H0', 'H1', 'b1')]
        const observed = new Map([['a.md', file('H6')]])
        const classified = classifyFolderUndo(steps, observed, blobOk, 'skip')
        expect(classified.map((c) => [c.status, c.executes])).toEqual([['ok', true], ['conflict', false]])
        expect(planFolderUndo(classified, observed).actions).toMatchObject([{ target: 'H5', targetKey: 'b2' }])
    })

    test('a blocked path is never absent and no choice executes it', () => {
        const steps = [edit('s1', 'H0', 'H1', 'b1')]
        const observed = new Map<string, Observed>([['a.md', { kind: 'blocked' }]])
        for (const decision of ['all', 'restore-anyway', 'skip'] as const) {
            const classified = classifyFolderUndo(steps, observed, blobOk, decision)
            expect(classified[0].status).toBe('blocked')
            if (decision !== 'all') {
                expect(planFolderUndo(classified, observed).actions).toEqual([])
            }
        }
    })

    test('a missing undo copy makes a step unrestorable even when it matches', () => {
        const observed = new Map([['a.md', file('H1')]])
        expect(classifyFolderUndo([edit('s1', 'H0', 'H1', null)], observed, blobOk, 'all')[0].status).toBe('unrestorable')
        expect(classifyFolderUndo([edit('s1', 'H0', 'H1', 'zz')], observed, blobOk, 'all')[0].status).toBe('unrestorable')
    })

    test('a conflicting step over the copy limit is skip-only; a matching step over it proceeds without a copy', () => {
        const big = file('H3', FOLDER_UNDO_BLOB_MAX + 1)
        const conflict = classifyFolderUndo([edit('s1', 'H0', 'H1', 'b1')], new Map([['a.md', big]]), blobOk, 'restore-anyway')
        expect(conflict[0]).toMatchObject({ status: 'too-large', executes: false })
        const matching = file('H1', FOLDER_UNDO_BLOB_MAX + 1)
        const plan = planFolderUndo(classifyFolderUndo([edit('s1', 'H0', 'H1', 'b1')], new Map([['a.md', matching]]), blobOk, 'all'), new Map([['a.md', matching]]))
        expect(plan.actions).toMatchObject([{ kind: 'replace', noCopy: true }])
    })

    test('a target equal to the observed state is a mark, not a call', () => {
        const steps = [edit('s2', 'H1', 'absent', 'b2'), edit('s1', 'absent', 'H1', null)]
        const observed = new Map([['a.md', { kind: 'absent' } as Observed]])
        const plan = planFolderUndo(classifyFolderUndo(steps, observed, blobOk, 'all'), observed)
        expect(plan.actions).toEqual([])
        expect(plan.marks).toEqual([{ rel: 'a.md', hash: 'absent', undoOf: ['s1', 's2'] }])
        expect(plan.total).toBe(1)
    })

    test('a create is a delete, a delete a create, and a create takes the target step\'s mode', () => {
        const created: PlanStep = { id: 'c', effects: [{ id: 'c', path: 'n.md', before: 'absent', after: 'H1', blobKey: null, mode: null }] }
        const deleted: PlanStep = { id: 'd', effects: [{ id: 'd', path: 'g.md', before: 'H0', after: 'absent', blobKey: 'b1', mode: 0o755 }] }
        const observed = new Map<string, Observed>([['n.md', file('H1')], ['g.md', { kind: 'absent' }]])
        const plan = planFolderUndo(classifyFolderUndo([deleted, created], observed, blobOk, 'all'), observed)
        expect(plan.actions).toMatchObject([
            { kind: 'create', rel: 'g.md', expect: 'absent', target: 'H0', mode: 0o755 },
            { kind: 'delete', rel: 'n.md', expect: 'H1', targetKey: null },
        ])
    })

    test('actions run creates, then replaces, then deletes, each in UTF-8 byte order (not UTF-16)', () => {
        expect(compareUtf8('！.md', '\u{1F600}.md')).toBeLessThan(0)
        expect(['\u{1F600}.md', '！.md'].sort()).toEqual(['\u{1F600}.md', '！.md'])
        const steps: PlanStep[] = ['\u{1F600}.md', '！.md', 'b.md'].map((path, index) => ({
            id: `s${index}`, effects: [{ id: `s${index}`, path, before: 'H0', after: 'absent', blobKey: 'b1', mode: null }],
        }))
        const observed = new Map<string, Observed>(steps.map((step) => [step.effects[0].path, { kind: 'absent' }]))
        const plan = planFolderUndo(classifyFolderUndo(steps, observed, blobOk, 'all'), observed)
        expect(plan.actions.map((action) => action.rel)).toEqual(['b.md', '！.md', '\u{1F600}.md'])
    })

    test('a move is two effects: a create of the source and a delete of the destination', () => {
        const move: PlanStep = {
            id: 'm', effects: [
                { id: 'm', path: 'a.md', before: 'H0', after: 'absent', blobKey: 'b1', mode: null },
                { id: 'm', path: 'b.md', before: 'absent', after: 'H0', blobKey: null, mode: null },
            ],
        }
        const observed = new Map<string, Observed>([['a.md', { kind: 'absent' }], ['b.md', file('H0')]])
        const plan = planFolderUndo(classifyFolderUndo([move], observed, blobOk, 'all'), observed)
        expect(plan.actions.map((action) => [action.kind, action.rel])).toEqual([['create', 'a.md'], ['delete', 'b.md']])
    })

    test('extras are listed in the undoOf of the path they overwrote, and in a mark', () => {
        const observed = new Map([['a.md', file('H2')]])
        const plan = planFolderUndo(classifyFolderUndo([edit('s1', 'H0', 'H2', 'b1')], observed, blobOk, 'all'), observed, [{ path: 'a.md', id: 's2' }])
        expect(plan.actions[0].undoOf).toEqual(['s1', 's2'])
    })

    describe('a file with a change that can\'t be restored (MC-16636)', () => {
        const move = (id: string, from: string, to: string, hash: string, blobKey: string | null): PlanStep => ({
            id, effects: [{ id, path: from, before: hash, after: 'absent', blobKey, mode: null }, { id, path: to, before: 'absent', after: hash, blobKey: null, mode: null }],
        })
        const made = (id: string, path: string, after: string): PlanStep => ({ id, effects: [{ id, path, before: 'absent', after, blobKey: null, mode: null }] })
        const plan = (steps: PlanStep[], observed: Map<string, Observed>, decision: 'restore-anyway' | 'skip') => {
            const classified = classifyFolderUndo(steps, observed, blobOk, decision)
            return { statuses: classified.map((item) => [item.step.id, item.status, item.executes]), ...planFolderUndo(classified, observed) }
        }

        test('(RR) T32 the oldest copy is gone: neither choice carries out a newer change of that file', () => {
            const steps = [edit('s2', 'H1', 'H2', 'b2'), edit('s1', 'H0', 'H1', 'gone')]
            for (const [seen, decision] of [['H3', 'restore-anyway'], ['H3', 'skip'], ['H2', 'restore-anyway'], ['H2', 'skip']] as const) {
                const result = plan(steps, new Map([['a.md', file(seen)]]), decision)
                expect(result.actions, `${seen} ${decision}`).toEqual([])
                expect(result.marks).toEqual([])
                expect(result.total).toBe(0)
                expect(result.skipped).toEqual([{ rel: 'a.md', reason: 'unrestorable' }])
            }
        })

        test('(RR) T33 the files a move ties to it are left alone in both directions, and a file apart is restored', () => {
            const steps = [edit('s6', 'D0', 'D1', 'b3', 'd.md'), edit('s5', 'H2', 'H3', 'b2', 'c.md'), move('s4', 'b.md', 'c.md', 'H2', 'b3'), edit('s3', 'H1', 'H2', 'b2', 'b.md'), move('s2', 'a.md', 'b.md', 'H1', 'b1'), edit('s1', 'H0', 'H1', 'gone')]
            const observed = new Map<string, Observed>([['a.md', { kind: 'absent' }], ['b.md', { kind: 'absent' }], ['c.md', file('H3')], ['d.md', file('mine')]])
            const result = plan(steps, observed, 'restore-anyway')
            expect(result.statuses).toEqual([['s6', 'conflict', true], ['s5', 'chained', false], ['s4', 'chained', false], ['s3', 'chained', false], ['s2', 'chained', false], ['s1', 'unrestorable', false]])
            expect(result.actions.map((action) => [action.kind, action.rel, action.target])).toEqual([['replace', 'd.md', 'D0']])
            expect([...result.skipped].sort((a, b) => a.rel < b.rel ? -1 : 1)).toEqual([{ rel: 'a.md', reason: 'unrestorable' }, { rel: 'b.md', reason: 'chained' }, { rel: 'c.md', reason: 'chained' }])
        })

        test.each([
            ['blocked', { kind: 'blocked' } as Observed],
            ['too-large', file('mine', FOLDER_UNDO_BLOB_MAX + 1)],
        ])('(RR) T34 a moved file whose new place is %s keeps the file made at its old place', (reason, seen) => {
            const steps = [made('s2', 'a.md', 'N'), move('s1', 'a.md', 'b.md', 'H0', 'b1')]
            const observed = new Map<string, Observed>([['a.md', file('N')], ['b.md', seen]])
            for (const decision of ['restore-anyway', 'skip'] as const) {
                const result = plan(steps, observed, decision)
                expect(result.actions).toEqual([])
                expect([...result.skipped].sort((a, b) => a.rel < b.rel ? -1 : 1)).toEqual([{ rel: 'a.md', reason: 'chained' }, { rel: 'b.md', reason }])
            }
        })

        test('(RR) T35 a file is named once, with its own reason', () => {
            const steps = [edit('s2', 'H1', 'H2', 'gone'), edit('s1', 'H0', 'H1', 'b1')]
            expect(plan(steps, new Map([['a.md', file('H2')]]), 'skip').skipped).toEqual([{ rel: 'a.md', reason: 'unrestorable' }])
        })

        test.each([
            ['the letter case of a folder', 'docs/readme.md', 'Docs/readme.md'],
            ['composed and decomposed accents', 'r\u00e9sum\u00e9.md', 're\u0301sume\u0301.md'],
            ['a letter with two lower-case forms', '\u03bf\u03b4\u03b7\u03b3\u03cc\u03c2.md', '\u039f\u0394\u0397\u0393\u038c\u03a3.md'],
        ])('(RR) T67 two names that differ in %s count as one file, and each keeps its own row', (_what, old, made2) => {
            const steps = [edit('s3', 'B0', 'B1', 'b1', 'b.md'), made('s2', made2, 'N'), edit('s1', 'H0', 'absent', 'gone', old)]
            const observed = new Map<string, Observed>([['b.md', file('B1')], [made2, file('N')], [old, { kind: 'absent' }]])
            for (const decision of ['restore-anyway', 'skip'] as const) {
                const result = plan(steps, observed, decision)
                expect(result.actions.map((action) => [action.kind, action.rel])).toEqual([['replace', 'b.md']])
                expect(result.skipped).toEqual([{ rel: made2, reason: 'chained' }, { rel: old, reason: 'unrestorable' }])
            }
        })

        test('(RR) T68 a move ties two spellings of a name: the files behind that move stay too', () => {
            const steps = [edit('s4', 'B0', 'B1', 'b1', 'b.md'), made('s3', 'x.md', 'N'), move('s2', 'x.md', 'README.md', 'X', 'b2'), edit('s1', 'H0', 'absent', 'b1', 'readme.md')]
            const observed = new Map<string, Observed>([['b.md', file('B1')], ['x.md', file('N')], ['README.md', file('X')], ['readme.md', { kind: 'blocked' }]])
            for (const decision of ['restore-anyway', 'skip'] as const) {
                const result = plan(steps, observed, decision)
                expect(result.actions.map((action) => [action.kind, action.rel])).toEqual([['replace', 'b.md']])
                expect(result.skipped).toEqual([{ rel: 'x.md', reason: 'chained' }, { rel: 'README.md', reason: 'chained' }, { rel: 'readme.md', reason: 'blocked' }])
            }
        })

        test('(CG) T36 a skipped changed file keeps the rule per change: only older changes go with it', () => {
            const steps = [made('s2', 'a.md', 'N'), move('s1', 'a.md', 'b.md', 'H0', 'b1')]
            const observed = new Map<string, Observed>([['a.md', file('N')], ['b.md', file('mine')]])
            const result = plan(steps, observed, 'skip')
            expect(result.statuses).toEqual([['s2', 'ok', true], ['s1', 'conflict', false]])
        })
    })
})

describe('caps, trim and sweep', () => {
    function many(count: number, over: Partial<FolderUndoEntry> = {}): FolderUndoEntry[] {
        return Array.from({ length: count }, (_x, index) => entry({ id: `e${index}`, op: 'create', rel: `f${index}.md`, at: 10 + index, ...over }))
    }

    test('the 51st entry evicts the oldest done one', () => {
        expect(selectCaps({ v: 1, entries: many(51) }, new Set())).toEqual(['e0'])
    })

    test('over 50 MiB evicts oldest first until under', () => {
        const entries = many(3, { size: 30 * 1024 * 1024 })
        expect(selectCaps({ v: 1, entries }, new Set())).toEqual(['e0', 'e1'])
    })

    test('marks are not counted and an orphaned mark goes', () => {
        const entries = [...many(50), entry({ id: 'k1', op: 'mark', rel: 'zz.md', undoOf: ['gone'] })]
        expect(selectCaps({ v: 1, entries }, new Set())).toEqual(['k1'])
    })

    test('a protected entry is never evicted; with only protected entries the caps stay exceeded', () => {
        const entries = many(51)
        expect(selectCaps({ v: 1, entries }, new Set(['e0']))).toEqual(['e1'])
        expect(selectCaps({ v: 1, entries }, new Set(entries.map((e) => e.id)))).toEqual([])
    })

    test('pending entries are neither counted nor evicted; the caps count and evict done entries only (E1)', () => {
        const entries = [entry({ id: 'p0', op: 'create', rel: 'p.md', state: 'pending', at: 1 }), ...many(51, { at: 100 })]
        expect(selectCaps({ v: 1, entries }, new Set())).toEqual(['e0'])
        // (i) 51 pending entries alone are not over the caps and none is evicted.
        expect(selectCaps({ v: 1, entries: many(51, { state: 'pending' }) }, new Set())).toEqual([])
        // (ii) 51 pending plus one done entry: the done entry is the only one counted, so nothing goes.
        expect(selectCaps({ v: 1, entries: [...many(51, { state: 'pending' }), entry({ id: 'd0', op: 'create', rel: 'd.md', at: 500 })] }, new Set())).toEqual([])
        // (iii) pending copies of 30 MiB each do not push a fresh done entry out.
        const heavy = many(2, { state: 'pending', size: 30 * 1024 * 1024 })
        expect(selectCaps({ v: 1, entries: [...heavy, entry({ id: 'd1', op: 'replace', rel: 'd.md', at: 500, size: 1024 * 1024 })] }, new Set())).toEqual([])
    })

    test('an undo entry stays while a step it reverses remains, and goes once they are gone', () => {
        const entries = [
            entry({ id: 'u', op: 'replace', rel: 'a.md', undoOf: ['e5'], at: 1, run: 'u-1' }),
            ...many(51, { at: 100 }),
        ]
        expect(selectCaps({ v: 1, entries }, new Set(['e0', 'e1']))).toEqual(['e2'])
        expect(selectCaps({ v: 1, entries: [entries[0], ...many(50, { at: 100 }).slice(10)] }, new Set())).toEqual([])
    })

    test('the trim drops entries over 30 days as a fixed point and skips the protected set', () => {
        const now = 1_900_000_000_000
        const old = now - (FOLDER_UNDO_CAPS.days + 1) * DAY
        const entries = [
            entry({ id: 's', op: 'create', rel: 'a.md', at: old }),
            entry({ id: 'u', op: 'delete', rel: 'a.md', undoOf: ['s'], at: old + 1, run: 'u-1' }),
            entry({ id: 'f', op: 'create', rel: 'f.md', at: now }),
            entry({ id: 'pin', op: 'create', rel: 'p.md', at: old }),
        ]
        expect(selectTrim({ v: 1, entries }, now, new Set(['pin']))).toEqual(['s', 'u'])
    })

    test('the sweep deletes an unreferenced blob over one hour old and keeps the rest', () => {
        const now = 1_900_000_000_000
        const oldId = newEntryId(now - 2 * 3_600_000, 'a'.repeat(16))
        const freshId = newEntryId(now - 60_000, 'b'.repeat(16))
        const usedId = newEntryId(now - 5 * 3_600_000, 'c'.repeat(16))
        const keys = [`consent/folder-undo/p-${oldId}`, `consent/folder-undo/p-${freshId}`, `consent/folder-undo/p-${usedId}`, 'consent/folder-undo/p-zz zz']
        const index = { v: 1 as const, entries: [entry({ id: usedId, op: 'replace', rel: 'a.md', preKey: keys[2] })] }
        expect(selectSweep(keys, index, now)).toEqual([keys[0]])
    })
})

describe('the limits a selector is given', () => {
    const MIB = 1024 * 1024
    const files = (count: number, size = 0): FolderUndoEntry[] =>
        Array.from({ length: count }, (_x, n) => entry({ id: `l${n}`, op: 'create', rel: `l${n}.md`, size }))
    const select = (entries: FolderUndoEntry[], entriesCap: number, bytes: number) =>
        selectCaps({ v: 1, entries }, new Set(), { entries: entriesCap, bytes, days: 30 })

    test('selectCaps keeps to the entry limit it is given, small or raised', () => {
        expect(select(files(3), 2, 1000)).toEqual(['l0'])
        expect(select(files(60), 60, 1000)).toEqual([])
        expect(select(files(61), 60, 1000)).toEqual(['l0'])
    })

    test('selectCaps keeps to the byte limit it is given, small or raised', () => {
        expect(select(files(3, 10), 50, 25)).toEqual(['l0'])
        expect(select(files(3, 30 * MIB), 50, 100 * MIB)).toEqual([])
        expect(select(files(3, 1e12), 3, Number.MAX_SAFE_INTEGER)).toEqual([])
        expect(select(files(3, 1e12), 2, Number.MAX_SAFE_INTEGER)).toEqual(['l0'])
    })

    test('selectWorkspaceCaps applies the limits it is given to each workspace', () => {
        const of = (ws: string, n: number) => entry({ id: `${ws}${n}`, op: 'create', rel: `${ws}${n}.md`, ws })
        const entries = [of('x', 0), of('y', 0), of('x', 1), of('y', 1), of('x', 2), of('y', 2), of('x', 3)]
        expect(selectWorkspaceCaps({ v: 1, entries }, new Set(), { entries: 2, bytes: MIB, days: 30 })).toEqual(['x0', 'y0', 'x1'])
    })

    test.each([10, 60])('selectTrim drops what is older than %i days and keeps what is younger', (days) => {
        const now = 1_900_000_000_000
        const entries = [
            entry({ id: 'older', op: 'create', rel: 'o.md', at: now - (days + 1) * DAY }),
            entry({ id: 'younger', op: 'create', rel: 'y.md', at: now - (days - 1) * DAY }),
        ]
        expect(selectTrim({ v: 1, entries }, now, new Set(), { entries: 50, bytes: MIB, days })).toEqual(['older'])
    })
})

describe('an Undo takes no room in the limits', () => {
    const change = (id: string, size = 0) => entry({ id, op: 'create', rel: `${id}.md`, size })
    const undone = (id: string, of: string[], size = 0) => entry({ id, op: 'delete', rel: `${of[0]}.md`, undoOf: of, size })
    const select = (entries: FolderUndoEntry[], entriesCap: number, bytes: number) =>
        selectCaps({ v: 1, entries }, new Set(), { entries: entriesCap, bytes, days: 30 })

    test('the copy of an Undo does not count against the byte limit while its change is kept', () => {
        expect(select([change('c0'), change('c1'), undone('u0', ['c0'], 4), undone('u1', ['c1'], 4)], 9, 5)).toEqual([])
        expect(select([change('d0', 3), change('c0', 2), undone('u0', ['c0'], 4)], 9, 5)).toEqual([])
        expect(select([change('d0', 3), change('c0', 3)], 9, 5)).toEqual(['d0'])
    })

    test('all copies together stay within twice the byte limit', () => {
        const entries = [change('c0'), change('c1'), change('c2'), undone('u0', ['c0'], 4), undone('u1', ['c1'], 4), undone('u2', ['c2'], 4)]
        expect(select(entries, 9, 5)).toEqual(['c0', 'c1', 'c2', 'u0', 'u1'])
    })

    test('the two undo entries of a move that has left share one slot', () => {
        const pair = () => [undone('ua', ['m']), undone('ub', ['m'])]
        expect(select([...pair(), change('d0'), change('d1')], 3, 5)).toEqual([])
        expect(select([...pair(), change('d0'), change('d1'), change('d2')], 3, 5)).toEqual(['ua', 'ub'])
    })

    test('an Undo of an Undo takes a slot', () => {
        const entries = [change('c0'), undone('u0', ['c0']), undone('r0', ['u0']), change('c1')]
        expect(select(entries, 3, 5)).toEqual([])
        expect(select(entries, 2, 5)).toEqual(['c0', 'u0'])
    })
})

describe('caps per workspace', () => {
    /** `count` done creates of workspace `ws`, ids `<prefix><n>`. */
    function group(prefix: string, ws: string, count: number, over: Partial<Omit<FolderUndoEntry, 'ws' | 'owner'>> = {}): FolderUndoEntry[] {
        return Array.from({ length: count }, (_x, n) => entry({ id: `${prefix}${n}`, op: 'create', rel: `${prefix}${n}.md`, ws, ...over }))
    }

    test('each workspace over the cap loses its own oldest entries, returned in index order', () => {
        const x = group('x', 'wsX', 52)
        const y = group('y', 'wsY', 51)
        const entries = x.flatMap((item, n) => n < y.length ? [item, y[n]] : [item])
        expect(selectWorkspaceCaps({ v: 1, entries }, new Set())).toEqual(['x0', 'y0', 'x1'])
    })

    test('the protected, undo, pending and mark rules hold inside each workspace', () => {
        const undo = entry({ id: 'u', op: 'replace', rel: 'x50.md', ws: 'wsX', undoOf: ['x50'], run: 'u-1' })
        const x = group('x', 'wsX', 51)
        const pending = group('p', 'wsX', 2, { state: 'pending' })
        const y = group('y', 'wsY', 51)
        const dead = entry({ id: 'm1', op: 'mark', rel: 'y0.md', ws: 'wsY', undoOf: ['y0'] })
        const kept = entry({ id: 'm2', op: 'mark', rel: 'y50.md', ws: 'wsY', undoOf: ['y50'] })
        // wsX counts 51 done (its 51 steps; the undo of a kept step takes no slot): that undo entry and the protected x0 stay.
        const entries = [pending[0], undo, ...x, pending[1], ...y, dead, kept]
        expect(selectWorkspaceCaps({ v: 1, entries }, new Set(['x0']))).toEqual(['x1', 'y0', 'm1'])
    })

    test('the grant entries of all subjects are one group, apart from every workspace', () => {
        const grants = Array.from({ length: 51 }, (_x, n) => entry({
            id: `g${n}`, op: 'create', rel: `g${n}.md`, owner: { kind: 'grant', sub: { kind: 'assistant', id: n % 2 === 0 ? 'a1' : 'a2' } },
        }))
        const x = group('x', 'wsX', 50)
        expect(selectWorkspaceCaps({ v: 2, entries: [...grants, ...x] }, new Set())).toEqual(['g0'])
    })

    test('the group is the workspace, not the root key', () => {
        const entries = Array.from({ length: 51 }, (_x, n) => entry({ id: `r${n}`, op: 'create', rel: `r${n}.md`, rootKey: n % 2 === 0 ? 'k1' : 'k2' }))
        expect(selectWorkspaceCaps({ v: 1, entries }, new Set())).toEqual(['r0'])
    })

    test('an index the whole-journal caps leave alone is left alone per workspace, when undo entries and marks share the ws of their steps', () => {
        let seed = 2626
        const random = (below: number): number => {
            seed = (seed * 48271) % 2147483647
            return seed % below
        }
        let trimmedByShared = 0
        let trimmedByWorkspace = 0
        let stillOver = 0
        for (let round = 0; round < 200; round++) {
            const workspaces = 1 + random(4)
            const entries: FolderUndoEntry[] = []
            const protectedIds = new Set<string>()
            const total = 20 + random(160)
            // Every other round protects most entries, so the shared caps can stay exceeded with nothing left to evict.
            const guarded = round % 2 === 0 ? 1 : 12
            for (let n = 0; n < total; n++) {
                const ws = `ws${random(workspaces)}`
                const id = `p${round}-${n}`
                // An undo never reverses a mark, so no `undoOf` names one.
                const earlier = entries.filter((item) => item.ws === ws && item.op !== 'mark')
                const kind = random(10)
                const size = random(8) === 0 ? random(8) * 1024 * 1024 : random(1000)
                const state = random(12) === 0 ? 'pending' as const : 'done' as const
                const reversed = earlier.length > 0 && kind < 3 ? earlier[random(earlier.length)].id : null
                entries.push(reversed === null
                    ? entry({ id, op: 'create', rel: `${id}.md`, ws, state, size })
                    : kind === 0
                        ? entry({ id, op: 'mark', rel: `${id}.md`, ws, undoOf: [reversed] })
                        : entry({ id, op: 'replace', rel: `${id}.md`, ws, state, size, undoOf: [reversed] }))
                if (random(15) < guarded) {
                    protectedIds.add(id)
                }
            }
            const shared = new Set(selectCaps({ v: 1, entries }, protectedIds))
            const left = entries.filter((item) => !shared.has(item.id))
            trimmedByShared += shared.size > 0 ? 1 : 0
            stillOver += left.filter((item) => item.op !== 'mark' && item.state === 'done').length > FOLDER_UNDO_CAPS.entries ? 1 : 0
            trimmedByWorkspace += selectWorkspaceCaps({ v: 1, entries }, protectedIds).length > 0 ? 1 : 0
            expect(selectWorkspaceCaps({ v: 1, entries: left }, protectedIds)).toEqual([])
        }
        // The generator reaches both selectors' eviction paths and indexes that stay over the caps.
        expect(trimmedByShared).toBeGreaterThan(50)
        expect(trimmedByWorkspace).toBeGreaterThan(20)
        expect(stillOver).toBeGreaterThan(20)
    })
})

describe('the previous link (#2888)', () => {
    const hex = (n: number) => n.toString(16).padStart(16, '0')
    const AT = 1_700_000_000_000
    const first = newEntryId(AT, hex(1))
    const second = newEntryId(AT + 1, hex(2), first)
    const third = newEntryId(AT + 2, hex(3), second)
    const change = (id: string, over: Partial<Omit<FolderUndoEntry, 'ws' | 'owner'>> = {}) => entry({ id, op: 'create', rel: `${id}.md`, ...over })
    const gone = (entries: FolderUndoEntry[]) => [...olderGoneRuns(entries, 'w', 'k')]

    test('(NR) P1 the link is the previous id\'s hex; the time reads back; other shapes have no link', () => {
        expect(second).toBe(`${(AT + 1).toString(36)}-${hex(2)}-${hex(1)}`)
        expect(newEntryId(AT + 1, hex(2), second)).toBe(`${(AT + 1).toString(36)}-${hex(2)}-${hex(2)}`)
        expect(idTime(second)).toBe(AT + 1)
        for (const id of [first, `${first}-${hex(9)}-x`, `a-${hex(5)}-nothex`, `a-nothex-${hex(9)}`, `a-${hex(5)}`]) {
            expect(gone([change(id)])).toEqual([])
        }
        expect(gone([change(`a-${hex(5)}-${hex(9)}`)])).toEqual(['r1'])
    })

    test('(NR) P2 an intact chain, a first change gone and a middle change gone', () => {
        expect(gone([change(first), change(second), change(third)])).toEqual([])
        expect(gone([change(second), change(third)])).toEqual(['r1'])
        expect(gone([change(first), change(third)])).toEqual(['r1'])
    })

    test('(NR) P2 a change undone then removed is not gone; a reversed Undo no longer counts', () => {
        const mark = entry({ id: 'm-1', op: 'mark', rel: 'x.md', run: 'u', undoOf: [first] })
        expect(gone([change(second), mark])).toEqual([])
        const undoEntry = entry({ id: 'u-1', op: 'delete', rel: 'x.md', run: 'u', undoOf: [first] })
        expect(gone([change(second), undoEntry])).toEqual([])
        const redo = entry({ id: 'u-2', op: 'create', rel: 'x.md', run: 'v', undoOf: ['u-1'] })
        expect(gone([change(second), undoEntry, redo])).toEqual(['r1'])
    })

    test('(NR) P2 the walk goes on through an undone change to the one before it', () => {
        const mark = entry({ id: 'm-2', op: 'mark', rel: 'x.md', run: 'u', undoOf: [second] })
        expect(gone([change(third), mark])).toEqual(['r1'])
        expect(gone([change(first), change(third), mark])).toEqual([])
    })

    test('(NR) P2 an id that names itself ends the walk, and only the run that lost changes is named', () => {
        const self = `a-${hex(7)}-${hex(7)}`
        expect(gone([change(self)])).toEqual([])
        expect(gone([change(second, { run: 'r1' }), change(newEntryId(AT, hex(8)), { run: 'r2' })])).toEqual(['r1'])
    })

    test('(NR) A5 a loss in one folder or for one owner names no run in another', () => {
        const lost = [change(second), change(third)]
        const otherFirst = newEntryId(AT, hex(8))
        const intact = (over: Partial<Omit<FolderUndoEntry, 'ws' | 'owner'>> & { ws?: string }) => [change(otherFirst, over), change(newEntryId(AT + 1, hex(9), otherFirst), over)]
        const folders = [...lost, ...intact({ rootKey: 'k2' })]
        expect([...olderGoneRuns(folders, 'w', 'k')]).toEqual(['r1'])
        expect([...olderGoneRuns(folders, 'w', 'k2')]).toEqual([])
        const owners = [...lost, ...intact({ ws: 'w2' })]
        expect([...olderGoneRuns(owners, 'w', 'k')]).toEqual(['r1'])
        expect([...olderGoneRuns(owners, 'w2', 'k')]).toEqual([])
    })

    test('(CG) P3 the codec keeps a three-part id at v1 and v2 and adds no key', () => {
        const workspace = change(second)
        const granted = entry({ id: third, op: 'create', rel: 'g.md', owner: { kind: 'grant', sub: { kind: 'assistant', id: 'a1' } } })
        for (const [entries, v] of [[[workspace], 1], [[workspace, granted], 2]] as const) {
            const decoded = decodeIndex(encodeIndex([...entries]))
            expect(decoded).toEqual({ kind: 'ok', index: { v, entries: [...entries] } })
        }
        expect(Object.keys(JSON.parse(new TextDecoder().decode(encodeIndex([workspace]))).entries[0]).sort()).toEqual(Object.keys(workspace).sort())
    })
})
