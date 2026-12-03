// @vitest-environment jsdom
/**
 * Applying an Iris list proposal over the real owner history service, the real setters, the real save marks and a store
 * double. The proposals are built by the real parse and snapshot over the live character, as the propose tools build them.
 * A proxy over the service forces refusals, throws and recorded calls; a planner wrapper injects one planner fault.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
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
                listOn: 'on',
                listOff: 'off',
            },
        },
    }
})

import { language } from 'src/lang'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { character } from 'src/ts/storage/database.svelte'
import { createOwnerHistoryService, type OwnerHistoryService, type StudioResult } from 'src/ts/studio/history/ownerHistory.svelte'
import type { LiveReader } from 'src/ts/studio/history/historyModel'
import { canonicalJson } from 'src/ts/studio/history/objectListOps'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock, type FakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { createLiveReader, resolveLiveTarget } from 'src/ts/studio/edit/studioSetters'
import { loreDelete } from 'src/ts/studio/edit/loreListOps'
import { trackedOf } from 'src/ts/studio/edit/loreListModel'
import { regexDelete } from 'src/ts/studio/edit/regexListOps'
import { bindStudioCharacterWhileClosed, resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { studioSwitch } from 'src/ts/studio/studioSwitch.svelte'
import { applyIrisProposal, runIrisTransaction, type IrisApplyOutcome } from '../irisApply'
import { applyListProposal, type ListPlanners } from '../irisListApply'
import { planGreetings, planLore, planRegex } from '../irisListPlan'
import { parseListArgs, snapshotListProposal } from '../irisListProposal'
import type { IrisListName, IrisListProposal } from '../irisListKind'

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const NAMED = { chaId: 'A', name: 'Alice' }

type Row = Record<string, unknown>
const characters = (): Row[] => DBState.db.characters as unknown as Row[]
const live = (): Row => characters()[0]
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const entry = (n: number, extra: Row = {}): Row => ({ key: `k${n}`, comment: `E${n}`, content: `c${n}`, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2, ...extra })
const script = (n: number, extra: Row = {}): Row => ({ comment: `S${n}`, in: `in${n}`, out: `out${n}`, type: 'editinput', ...extra })
const loreRows = (count: number): Row[] => Array.from({ length: count }, (_, n) => entry(n))
const scriptRows = (count: number): Row[] => Array.from({ length: count }, (_, n) => script(n))

function fresh(extra: Row = {}): Row {
    return {
        type: 'character', chaId: 'A', name: 'Alice', desc: 'd0', firstMessage: 'f0', chats: [], chatPage: 0,
        globalLore: [], customscript: [], alternateGreetings: [], ...extra,
    }
}

function build(): { service: OwnerHistoryService, clock: FakeClock } {
    const clock = createFakeClock(1000)
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        getVisitId: () => '',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
    })
    return { service, clock }
}

function install(row: Row): void {
    DBState.db.characters = [row] as unknown as typeof DBState.db.characters
}

async function ready(service: OwnerHistoryService): Promise<void> {
    await service.whenReady(A)
    expect(bindStudioCharacterWhileClosed('A')).toBe(true)
}

function proposalFor(list: IrisListName, args: unknown): IrisListProposal {
    const parsed = parseListArgs(list, args, NAMED)
    if (parsed.ok === false) throw new Error(parsed.error)
    const snapshot = snapshotListProposal(live() as unknown as character, parsed.parsed)
    if (snapshot.ok === false) throw new Error(snapshot.error)
    return snapshot.proposal
}

const run = (service: OwnerHistoryService, proposal: IrisListProposal, isLive: () => boolean = () => true): Promise<IrisApplyOutcome> =>
    applyIrisProposal(proposal, isLive, { loadService: async () => service })

/** Calls the list apply directly, so a test can pass an injected planner. */
async function direct(service: OwnerHistoryService, proposal: IrisListProposal, plan?: ListPlanners): Promise<IrisApplyOutcome> {
    await ready(service)
    const resolved = resolveLiveTarget(A)
    if (resolved.ok === false) throw new Error('not selected')
    return applyListProposal(proposal, { service, owner: A, reader: createLiveReader(resolved.target), run: runIrisTransaction, banner: null, studioReachable: true, plan })
}

const doneIds = (service: OwnerHistoryService): string[] => service.view(A).done.map((step) => step.id)
const comments = (rows: unknown): unknown[] => (rows as Row[]).map((row) => row.comment)

type Wrapped = 'objEdit' | 'greetingEdit' | 'greetingDelete' | 'greetingMove' | 'greetingAppendMany' | 'undo'
type Hook = StudioResult | 'throw' | 'throw-after'
type Hooks = Partial<Record<Wrapped, (call: number) => Hook | undefined>>

/** A service that counts its calls per method and, per call number, answers a given result or throws instead of (or after) the real call. */
function proxied(service: OwnerHistoryService, hooks: Hooks): { service: OwnerHistoryService, calls: Record<Wrapped, number> } {
    const calls: Record<Wrapped, number> = { objEdit: 0, greetingEdit: 0, greetingDelete: 0, greetingMove: 0, greetingAppendMany: 0, undo: 0 }
    const wrap = <Args extends unknown[]>(name: Wrapped, real: (...args: Args) => StudioResult): ((...args: Args) => StudioResult) => (...args) => {
        calls[name] += 1
        const hook = hooks[name]?.(calls[name])
        if (hook === 'throw') throw new Error('injected')
        if (hook !== undefined && hook !== 'throw-after') return hook
        const result = real(...args)
        if (hook === 'throw-after') throw new Error('injected after the write')
        return result
    }
    return {
        calls,
        service: {
            ...service,
            objEdit: wrap('objEdit', service.objEdit),
            greetingEdit: wrap('greetingEdit', service.greetingEdit),
            greetingDelete: wrap('greetingDelete', service.greetingDelete),
            greetingMove: wrap('greetingMove', service.greetingMove),
            greetingAppendMany: wrap('greetingAppendMany', service.greetingAppendMany),
            undo: wrap('undo', service.undo),
        },
    }
}

const REFUSAL: StudioResult = { ok: false, reason: 'precondition' }

beforeEach(() => {
    h.marks = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioSwitch.enabled = true
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    studioSwitch.enabled = false
})

describe('T-D1 a delete that is undone leaves no Recently-Deleted item', () => {
    test('lore, regex and greetings', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(3), customscript: scriptRows(2), alternateGreetings: ['G0', 'G1', 'G2'] }))
        await ready(service)
        const reader = createLiveReader({ character: live() as unknown as character, chat: null })
        const lore = reader.objList?.('lore') ?? []
        const regex = reader.objList?.('regex') ?? []

        expect(service.objEdit(A, loreDelete(trackedOf(lore, 1)!, 1).build, { reportStep: true }).ok).toBe(true)
        expect(service.view(A).deleted).toHaveLength(1)
        expect(service.undo(A).ok).toBe(true)
        expect(service.view(A).deleted).toHaveLength(0)
        expect(comments(live().globalLore)).toEqual(['E0', 'E1', 'E2'])

        expect(service.objEdit(A, regexDelete(regex[0], 0, 1).build, { reportStep: true }).ok).toBe(true)
        expect(service.view(A).deleted).toHaveLength(1)
        expect(service.undo(A).ok).toBe(true)
        expect(service.view(A).deleted).toHaveLength(0)
        expect(comments(live().customscript)).toEqual(['S0', 'S1'])

        expect(service.greetingDelete(A, 1).ok).toBe(true)
        expect(service.view(A).deleted).toHaveLength(1)
        expect(service.undo(A).ok).toBe(true)
        expect(service.view(A).deleted).toHaveLength(0)
        expect(live().alternateGreetings).toEqual(['G0', 'G1', 'G2'])
    })
})

describe('T-A17 a Svelte state proxy keeps the identity the apply relies on', () => {
    test('id-less lore rows: a delete, then a change, then a move apply as planned and Undo restores them', async () => {
        const { service } = build()
        const raw = loreRows(5)
        const chars = $state([fresh({ globalLore: raw })])
        DBState.db.characters = chars as unknown as typeof DBState.db.characters
        const rows = characters()[0].globalLore as Row[]
        // The precondition of the whole test: the rows the apply reads are reactive proxies, not the plain objects.
        expect(rows).not.toBe(raw)
        expect(rows[1]).not.toBe(raw[1])
        const original = plain(rows)
        const proposal = proposalFor('globalLore', { changes: [
            { op: 'delete', index: 1, name: 'E1' },
            { op: 'change', index: 3, name: 'E3', content: 'c3b' },
            { op: 'move', index: 4, name: 'E4', before: 0 },
        ] })
        await ready(service)
        const outcome = await run(service, proposal)
        expect(outcome).toMatchObject({ kind: 'applied', labels: proposal.changes.map((change) => change.label) })
        const now = characters()[0].globalLore as Row[]
        expect(comments(now)).toEqual(['E4', 'E0', 'E2', 'E3'])
        expect(now[3].content).toBe('c3b')
        expect(service.view(A).done).toHaveLength(3)
        for (let n = 0; n < 3; n++) expect(service.undo(A).ok).toBe(true)
        expect(plain(characters()[0].globalLore)).toEqual(original)
        expect(service.view(A).deleted).toHaveLength(0)
    })
})

describe('T-A18 a delete and a move after an earlier delete land on the rows read, not on the rows at their hints', () => {
    const changes = [
        { op: 'delete', index: 0, name: 'E0' },
        { op: 'delete', index: 3, name: 'E3' },
        { op: 'move', index: 4, name: 'E4', before: 1 },
    ]

    async function applyAndUndo(): Promise<void> {
        const { service } = build()
        const original = plain(live().globalLore)
        const proposal = proposalFor('globalLore', { changes })
        await ready(service)
        const outcome = await run(service, proposal)
        expect(outcome).toMatchObject({ kind: 'applied', labels: proposal.changes.map((change) => change.label) })
        // The second delete and the move are written at hints 2 and 2, not at their read indexes 3 and 4.
        expect(comments(live().globalLore)).toEqual(['E4', 'E1', 'E2'])
        expect(service.view(A).done).toHaveLength(3)
        for (let n = 0; n < 3; n++) expect(service.undo(A).ok).toBe(true)
        expect(plain(live().globalLore)).toEqual(original)
        expect(service.view(A).deleted).toHaveLength(0)
    }

    test('id-less lore rows, plain', async () => {
        install(fresh({ globalLore: loreRows(5) }))
        await applyAndUndo()
    })

    test('id-less lore rows, reactive state proxies', async () => {
        const chars = $state([fresh({ globalLore: loreRows(5) })])
        DBState.db.characters = chars as unknown as typeof DBState.db.characters
        await applyAndUndo()
    })
})

describe('a landed apply', () => {
    test('A1 lore: add, change, delete and move land with Studio never opened, one step each, and Undo restores the list', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(5) }))
        const original = plain(live().globalLore)
        const proposal = proposalFor('globalLore', { changes: [
            { op: 'change', index: 1, name: 'E1', content: 'c1b' },
            { op: 'delete', index: 2, name: 'E2' },
            { op: 'move', index: 4, name: 'E4', before: 0 },
            { op: 'add', comment: 'New', content: 'n' },
        ] })
        await service.whenReady(A)
        const outcome = await run(service, proposal)
        expect(outcome).toMatchObject({ kind: 'applied', labels: proposal.changes.map((change) => change.label), studioReachable: true })
        const rows = live().globalLore as Row[]
        expect(comments(rows)).toEqual(['E4', 'E0', 'E1', 'E3', 'New'])
        expect(rows[2].content).toBe('c1b')
        expect(typeof rows[4].id).toBe('string')
        expect(service.view(A).done).toHaveLength(4)
        for (let n = 0; n < 4; n++) expect(service.undo(A).ok).toBe(true)
        expect(plain(live().globalLore)).toEqual(original)
        expect(service.view(A).deleted).toHaveLength(0)
    })

    test('A2 regex: a flag change sets ableFlag, and the four steps are undone one by one', async () => {
        const { service } = build()
        install(fresh({ customscript: scriptRows(4) }))
        const original = plain(live().customscript)
        const proposal = proposalFor('customscript', { changes: [
            { op: 'change', index: 1, name: 'S1', flags: 'gi' },
            { op: 'delete', index: 2, name: 'S2' },
            { op: 'move', index: 3, name: 'S3', before: 0 },
            { op: 'add', comment: 'New', in: 'x', out: 'y' },
        ] })
        await service.whenReady(A)
        const outcome = await run(service, proposal)
        expect(outcome.kind).toBe('applied')
        const rows = live().customscript as Row[]
        expect(comments(rows)).toEqual(['S3', 'S0', 'S1', 'New'])
        expect(rows[2]).toMatchObject({ flag: 'gi', ableFlag: true })
        expect(service.view(A).done).toHaveLength(4)
        for (let n = 0; n < 4; n++) expect(service.undo(A).ok).toBe(true)
        expect(plain(live().customscript)).toEqual(original)
        expect(service.view(A).deleted).toHaveLength(0)
    })

    test('A3 greetings: the context chat follows its text, and Undo restores the list and the chat', async () => {
        const { service } = build()
        install(fresh({ alternateGreetings: ['G0', 'G1', 'G2', 'G3'], chats: [{ id: 'chat1', name: 'c', message: [], fmIndex: 2 }] }))
        const proposal = proposalFor('alternateGreetings', { changes: [
            { op: 'change', index: 0, text: 'G0b' },
            { op: 'delete', index: 1 },
            { op: 'move', index: 3, before: 0 },
            { op: 'add', text: 'G4' },
        ] })
        await service.whenReady(A)
        const outcome = await run(service, proposal)
        expect(outcome.kind).toBe('applied')
        expect(live().alternateGreetings).toEqual(['G3', 'G0b', 'G2', 'G4'])
        expect((live().chats as Row[])[0].fmIndex).toBe(2)
        expect(service.view(A).done).toHaveLength(4)
        for (let n = 0; n < 4; n++) expect(service.undo(A).ok).toBe(true)
        expect(live().alternateGreetings).toEqual(['G0', 'G1', 'G2', 'G3'])
        expect((live().chats as Row[])[0].fmIndex).toBe(2)
        expect(service.view(A).deleted).toHaveLength(0)
    })

    test('A8 a move inside a folder lands and the entry stays in its folder', async () => {
        const { service } = build()
        install(fresh({ globalLore: [
            entry(0, { mode: 'folder', key: 'folder:f1', comment: 'F' }),
            entry(1, { folder: 'folder:f1' }),
            entry(2, { folder: 'folder:f1' }),
            entry(3),
        ] }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'move', index: 2, name: 'E2', before: 1 }] })
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('applied')
        const rows = live().globalLore as Row[]
        expect(comments(rows)).toEqual(['F', 'E2', 'E1', 'E3'])
        expect(rows[1].folder).toBe('folder:f1')
        expect(rows[3].folder).toBeUndefined()
    })

    test('T-A10 flags sets ableFlag, and null turns it off and keeps the flag text', async () => {
        const { service } = build()
        install(fresh({ customscript: [script(0), script(1, { flag: 'gi', ableFlag: true })] }))
        await service.whenReady(A)
        expect((await run(service, proposalFor('customscript', { changes: [{ op: 'change', index: 0, name: 'S0', flags: 'g' }] }))).kind).toBe('applied')
        expect((live().customscript as Row[])[0]).toMatchObject({ flag: 'g', ableFlag: true })
        expect((await run(service, proposalFor('customscript', { changes: [{ op: 'change', index: 1, name: 'S1', flags: null }] }))).kind).toBe('applied')
        expect((live().customscript as Row[])[1]).toMatchObject({ flag: 'gi', ableFlag: false })
    })

    test('the step of every change carries no confirmed key and every obj write reports its step', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(2) }))
        await service.whenReady(A)
        const options: unknown[] = []
        const spy: OwnerHistoryService = { ...service, objEdit: (owner, builder, option) => { options.push(option); return service.objEdit(owner, builder, option) } }
        expect((await run(spy, proposalFor('globalLore', { changes: [{ op: 'change', index: 0, name: 'E0', content: 'x' }, { op: 'delete', index: 1, name: 'E1' }] }))).kind).toBe('applied')
        expect(options).toEqual([{ reportStep: true }, { reportStep: true }])
    })
})

describe('a refused apply', () => {
    test('T-A2 another open character is the wrong character and nothing is written', async () => {
        const { service } = build()
        DBState.db.characters = [fresh({ globalLore: loreRows(2) }), fresh({ chaId: 'B' })] as unknown as typeof DBState.db.characters
        const proposal = proposalFor('globalLore', { changes: [{ op: 'delete', index: 0, name: 'E0' }] })
        selIdState.selId = 1
        expect(await run(service, proposal)).toEqual({ kind: 'wrong-character' })
        expect(comments(live().globalLore)).toEqual(['E0', 'E1'])
        expect(service.view(A).done).toHaveLength(0)
    })

    test('a card that is no longer live is discarded', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(2) }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'delete', index: 0, name: 'E0' }] })
        expect(await run(service, proposal, () => false)).toEqual({ kind: 'discarded' })
        expect(comments(live().globalLore)).toEqual(['E0', 'E1'])
    })

    test('T-A4 a touched lore field the user edited is stale, and the user text stays', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(3) }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'change', index: 1, name: 'E1', content: 'iris' }, { op: 'change', index: 2, name: 'E2', content: 'iris2' }] })
        ;(live().globalLore as Row[])[1].content = 'user text'
        await service.whenReady(A)
        const outcome = await run(service, proposal)
        expect(outcome).toEqual({ kind: 'stale', labels: [proposal.changes[0].label] })
        expect((live().globalLore as Row[])[1].content).toBe('user text')
        expect((live().globalLore as Row[])[2].content).toBe('c2')
        expect(service.view(A).done).toHaveLength(0)
    })

    test('T-A4b an entry with an id: a touched field the user edited is stale although the id still finds the entry', async () => {
        const { service } = build()
        install(fresh({ globalLore: [entry(0, { id: 'u0' }), entry(1, { id: 'u1' })] }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'change', index: 0, name: 'E0', content: 'iris0' }, { op: 'change', index: 1, name: 'E1', content: 'iris' }] })
        ;(live().globalLore as Row[])[0].content = 'user 0'
        ;(live().globalLore as Row[])[1].content = 'user text'
        await service.whenReady(A)
        expect(await run(service, proposal)).toEqual({ kind: 'stale', labels: proposal.changes.map((change) => change.label) })
        expect((live().globalLore as Row[])[1].content).toBe('user text')
        expect(service.view(A).done).toHaveLength(0)
    })

    test('T-A4c an entry with an id: an untouched field the user edited does not make the change stale', async () => {
        const { service } = build()
        install(fresh({ globalLore: [entry(0), entry(1, { id: 'u1' })] }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'change', index: 1, name: 'E1', content: 'iris' }] })
        ;(live().globalLore as Row[])[1].key = 'user key'
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('applied')
        expect(live().globalLore).toMatchObject([{}, { key: 'user key', content: 'iris' }])
    })

    test('T-A4d an id-less entry whose untouched field the user edited is stale: the row is found by its whole JSON', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(2) }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'change', index: 1, name: 'E1', content: 'iris' }] })
        ;(live().globalLore as Row[])[1].key = 'user key'
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('stale')
        expect((live().globalLore as Row[])[1].content).toBe('c1')
        expect(service.view(A).done).toHaveLength(0)
    })

    test('T-A5 id-less rows: a delete after the user edited the entry, or after the entry was removed, is stale and no other row is lost', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(4) }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'delete', index: 2, name: 'E2' }] })
        ;(live().globalLore as Row[])[2].comment = 'renamed'
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('stale')
        expect(comments(live().globalLore)).toEqual(['E0', 'E1', 'renamed', 'E3'])

        ;(live().globalLore as Row[]).splice(2, 1)
        const removed = await run(service, proposal)
        expect(removed.kind).toBe('stale')
        expect(comments(live().globalLore)).toEqual(['E0', 'E1', 'E3'])
        expect(service.view(A).done).toHaveLength(0)
    })

    test('S1 two changes that would resolve to one surviving id-less twin are stale: the twin is neither changed nor deleted', async () => {
        // Guard: two changes of one proposal must never land on the one surviving twin; red only when both the twin count and the `claimed` set are removed. The twin count
        // in the target refuses the second change at resolve time; the `claimed` set of the lore apply backs it.
        const { service } = build()
        install(fresh({ globalLore: [entry(0), entry(0), entry(2)] }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'change', index: 0, name: 'E0', content: 'new' }, { op: 'delete', index: 1, name: 'E0' }] })
        ;(live().globalLore as Row[]).splice(0, 1)
        await service.whenReady(A)
        const outcome = await run(service, proposal)
        expect(outcome.kind).toBe('stale')
        expect(comments(live().globalLore)).toEqual(['E0', 'E2'])
        expect((live().globalLore as Row[])[0].content).toBe('c0')
        expect(service.view(A).done).toHaveLength(0)
    })

    test('ED1 an id-less delete whose read twin the user already removed is stale: the identical survivor is not deleted in its place', async () => {
        // Regression reproducer for the twin count in the lore target (P2).
        const { service } = build()
        install(fresh({ globalLore: [entry(0), entry(0), entry(2)] }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'delete', index: 1, name: 'E0' }] })
        ;(live().globalLore as Row[]).splice(0, 1)
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('stale')
        expect(comments(live().globalLore)).toEqual(['E0', 'E2'])
        expect(service.view(A).done).toHaveLength(0)
    })

    test('ED2 a move whose entry the user put into another folder after the read is stale', async () => {
        const { service } = build()
        install(fresh({ globalLore: [
            entry(0, { mode: 'folder', key: 'folder:f1', comment: 'F' }),
            entry(1, { mode: 'folder', key: 'folder:f2', comment: 'G' }),
            entry(2, { folder: 'folder:f1', id: 'u2' }),
            entry(3, { folder: 'folder:f1', id: 'u3' }),
            entry(4, { folder: 'folder:f1', id: 'u4' }),
        ] }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'move', index: 2, name: 'E2', before: 4 }] })
        ;(live().globalLore as Row[])[2].folder = 'folder:f2'
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('stale')
        expect((live().globalLore as Row[])[2].folder).toBe('folder:f2')
        expect(service.view(A).done).toHaveLength(0)
    })

    test('T-A5b a delete of an entry that has an id is stale after the user edited the entry, though the id still finds it', async () => {
        const { service } = build()
        install(fresh({ globalLore: [entry(0), entry(1), entry(2, { id: 'u2' })] }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'delete', index: 2, name: 'E2' }] })
        ;(live().globalLore as Row[])[2].content = 'user text'
        await service.whenReady(A)
        expect(await run(service, proposal)).toEqual({ kind: 'stale', labels: [proposal.changes[0].label] })
        expect(comments(live().globalLore)).toEqual(['E0', 'E1', 'E2'])
        expect(service.view(A).done).toHaveLength(0)
    })

    test('a move whose anchor left its container is stale', async () => {
        const { service } = build()
        install(fresh({ globalLore: [entry(0, { mode: 'folder', key: 'folder:f1', comment: 'F' }), entry(1, { folder: 'folder:f1' }), entry(2, { folder: 'folder:f1' })] }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'move', index: 2, name: 'E2', before: 1 }] })
        delete (live().globalLore as Row[])[1].folder
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('stale')
        expect(service.view(A).done).toHaveLength(0)
    })

    test('a regex row that changed at all is stale', async () => {
        const { service } = build()
        install(fresh({ customscript: scriptRows(3) }))
        const proposal = proposalFor('customscript', { changes: [{ op: 'delete', index: 1, name: 'S1' }] })
        ;(live().customscript as Row[])[1].out = 'user'
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('stale')
        expect(comments(live().customscript)).toEqual(['S0', 'S1', 'S2'])
    })

    test('T-A6 greetings: a change to another entry, or a removal of an equal one, is stale while the target index still holds its text', async () => {
        const { service } = build()
        install(fresh({ alternateGreetings: ['A', 'B', 'C'] }))
        const first = proposalFor('alternateGreetings', { changes: [{ op: 'change', index: 1, text: 'B2' }] })
        ;(live().alternateGreetings as string[])[0] = 'user'
        await service.whenReady(A)
        expect(await run(service, first)).toEqual({ kind: 'stale', labels: [language.altGreet] })
        expect(live().alternateGreetings).toEqual(['user', 'B', 'C'])

        install(fresh({ alternateGreetings: ['A', 'A', 'B'] }))
        const second = proposalFor('alternateGreetings', { changes: [{ op: 'change', index: 0, text: 'A2' }] })
        ;(live().alternateGreetings as string[]).splice(0, 1)
        expect((await run(service, second)).kind).toBe('stale')
        expect(live().alternateGreetings).toEqual(['A', 'B'])
        expect(service.view(A).done).toHaveLength(0)
    })

    test('a lore list that holds a value with no JSON form fails before the first write', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(3) }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'delete', index: 1, name: 'E1' }] })
        ;(live().globalLore as Row[]).push({ comment: 'big', n: 10n })
        expect(canonicalJson((live().globalLore as Row[])[3])).toBeNull()
        await service.whenReady(A)
        const { service: counted, calls } = proxied(service, {})
        expect(await run(counted, proposal)).toEqual({ kind: 'failed' })
        expect(calls.objEdit).toBe(0)
        expect(service.view(A).done).toHaveLength(0)
    })
})

describe('all or nothing', () => {
    const four = (): IrisListProposal => proposalFor('globalLore', { changes: [0, 1, 2, 3].map((n) => ({ op: 'change', index: n, name: `E${n}`, content: `new${n}` })) })

    test('T-A3 a refusal at write 3, and a throw after write 3 landed, end failed with the steps and the list as before', async () => {
        for (const hook of [REFUSAL, 'throw-after'] as const) {
            const { service } = build()
            install(fresh({ globalLore: loreRows(4) }))
            const original = plain(live().globalLore)
            const proposal = four()
            await service.whenReady(A)
            const { service: faulty } = proxied(service, { objEdit: (call) => (call === 3 ? hook : undefined) })
            expect(await run(faulty, proposal)).toEqual({ kind: 'failed' })
            expect(plain(live().globalLore)).toEqual(original)
            expect(doneIds(service)).toEqual([])
        }
    })

    test('T-A8 an unchanged answer is a refusal: step 1 is undone and writes 3 and 4 are never called', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(4) }))
        const original = plain(live().globalLore)
        const proposal = four()
        await service.whenReady(A)
        const { service: faulty, calls } = proxied(service, { objEdit: (call) => (call === 2 ? { ok: true, unchanged: true } : undefined) })
        expect(await run(faulty, proposal)).toEqual({ kind: 'failed' })
        expect(calls.objEdit).toBe(2)
        expect(plain(live().globalLore)).toEqual(original)
        expect(doneIds(service)).toEqual([])
    })

    test('T-A9 a write that reports ok and lands nothing is caught by the verify step', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(4) }))
        const original = plain(live().globalLore)
        const proposal = four()
        await service.whenReady(A)
        const { service: faulty } = proxied(service, { objEdit: (call) => (call === 4 ? { ok: true } : undefined) })
        expect(await run(faulty, proposal)).toEqual({ kind: 'failed' })
        expect(plain(live().globalLore)).toEqual(original)
        expect(doneIds(service)).toEqual([])
    })

    test.each(['refused', 'throws'] as const)('T-A15 a rollback that cannot undo ends partial and keeps the landed steps (%s)', async (kind) => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(4) }))
        const proposal = four()
        await service.whenReady(A)
        const { service: faulty } = proxied(service, {
            objEdit: (call) => (call === 3 ? REFUSAL : undefined),
            undo: (call) => (call === 1 ? (kind === 'refused' ? REFUSAL : 'throw') : undefined),
        })
        expect(await run(faulty, proposal)).toEqual({ kind: 'partial', labels: [language.loreBook], studioReachable: true })
        expect(service.view(A).done).toHaveLength(2)
        expect(comments(live().globalLore)).toEqual(['E0', 'E1', 'E2', 'E3'])
        expect((live().globalLore as Row[]).map((row) => row.content)).toEqual(['new0', 'new1', 'c2', 'c3'])
    })

    test.each(['refused', 'throws'] as const)('T-A15 a rollback that cannot undo ends partial on a regex list and on a greeting list too (%s)', async (kind) => {
        const hooks = {
            undo: (call: number) => (call === 1 ? (kind === 'refused' ? REFUSAL : 'throw') : undefined),
        } satisfies Hooks

        const regex = build()
        install(fresh({ customscript: scriptRows(4) }))
        const regexProposal = proposalFor('customscript', { changes: [0, 1, 2, 3].map((n) => ({ op: 'change', index: n, name: `S${n}`, out: `new${n}` })) })
        await regex.service.whenReady(A)
        const { service: regexFaulty } = proxied(regex.service, { ...hooks, objEdit: (call) => (call === 3 ? REFUSAL : undefined) })
        expect(await run(regexFaulty, regexProposal)).toEqual({ kind: 'partial', labels: [language.regex], studioReachable: true })
        expect(regex.service.view(A).done).toHaveLength(2)
        expect((live().customscript as Row[]).map((row) => row.out)).toEqual(['new0', 'new1', 'out2', 'out3'])

        const greetings = build()
        install(fresh({ alternateGreetings: ['A', 'B', 'C', 'D'] }))
        const greetingProposal = proposalFor('alternateGreetings', { changes: [0, 1, 2, 3].map((n) => ({ op: 'change', index: n, text: `new${n}` })) })
        await greetings.service.whenReady(A)
        const { service: greetingFaulty } = proxied(greetings.service, { ...hooks, greetingEdit: (call) => (call === 3 ? REFUSAL : undefined) })
        expect(await run(greetingFaulty, greetingProposal)).toEqual({ kind: 'partial', labels: [language.altGreet], studioReachable: true })
        expect(greetings.service.view(A).done).toHaveLength(2)
        expect(live().alternateGreetings).toEqual(['new0', 'new1', 'C', 'D'])
    })

    test('E1 a net-zero proposal that is rolled back is failed, not applied', async () => {
        const { service } = build()
        install(fresh({ alternateGreetings: ['A', 'B', 'X'], chats: [{ id: 'chat1', name: 'c', message: [], fmIndex: -1 }] }))
        const proposal = proposalFor('alternateGreetings', { changes: [{ op: 'delete', index: 2 }, { op: 'add', text: 'X' }] })
        await service.whenReady(A)
        const { service: faulty } = proxied(service, { greetingAppendMany: (call) => (call === 1 ? REFUSAL : undefined) })
        expect(await run(faulty, proposal)).toEqual({ kind: 'failed' })
        expect(live().alternateGreetings).toEqual(['A', 'B', 'X'])
        expect(doneIds(service)).toEqual([])
        expect(service.view(A).deleted).toHaveLength(0)
    })

    test('T-A16 a greeting rollback that cannot replay the first-message follow of an id-less chat ends partial; with a unique id it is failed', async () => {
        for (const withId of [false, true]) {
            const { service } = build()
            install(fresh({ alternateGreetings: ['A', 'B', 'C'], chats: [{ ...(withId ? { id: 'chat1' } : {}), name: 'c', message: [], fmIndex: 2 }] }))
            const proposal = proposalFor('alternateGreetings', { changes: [{ op: 'delete', index: 0 }, { op: 'change', index: 2, text: 'C2' }] })
            await service.whenReady(A)
            const { service: faulty } = proxied(service, { greetingEdit: (call) => (call === 1 ? REFUSAL : undefined) })
            const outcome = await run(faulty, proposal)
            expect(live().alternateGreetings).toEqual(['A', 'B', 'C'])
            const fm = (live().chats as Row[])[0].fmIndex
            if (withId) {
                expect(fm).toBe(2)
                expect(outcome).toEqual({ kind: 'failed' })
            } else {
                // The precondition of the partial answer: the follow of a chat without an id is not replayed by the undo.
                expect(fm).toBe(1)
                expect(outcome).toEqual({ kind: 'partial', labels: [language.altGreet], studioReachable: true })
            }
        }
    })
})

describe('write-time identity (a planner fault)', () => {
    test('T-A12(a) lore: a wrong hint still lands on the identified entry', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(4) }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'change', index: 2, name: 'E2', content: 'new' }] })
        const plan: ListPlanners = {
            lore: (rows, changes) => {
                const planned = planLore(rows, changes)
                if (planned.ok) planned.steps[0] = { ...planned.steps[0], hint: planned.steps[0].hint + 1 }
                return planned
            },
            regex: planRegex,
            greetings: planGreetings,
        }
        expect((await direct(service, proposal, plan)).kind).toBe('applied')
        expect((live().globalLore as Row[]).map((row) => row.content)).toEqual(['c0', 'c1', 'new', 'c3'])
    })

    test('T-A12(b) regex: a wrong hint still lands on the identified script', async () => {
        const { service } = build()
        install(fresh({ customscript: scriptRows(4) }))
        const proposal = proposalFor('customscript', { changes: [{ op: 'change', index: 2, name: 'S2', out: 'new' }] })
        const plan: ListPlanners = {
            lore: planLore,
            regex: (rows, changes) => {
                const planned = planRegex(rows, changes)
                if (planned.ok) planned.steps[0] = { ...planned.steps[0], hint: planned.steps[0].hint + 1 }
                return planned
            },
            greetings: planGreetings,
        }
        expect((await direct(service, proposal, plan)).kind).toBe('applied')
        expect((live().customscript as Row[]).map((row) => row.out)).toEqual(['out0', 'out1', 'new', 'out3'])
    })

    test('T-A12(c) greetings: a wrong hint on distinct texts is refused before the service is called', async () => {
        const { service } = build()
        install(fresh({ alternateGreetings: ['A', 'B', 'C'] }))
        const proposal = proposalFor('alternateGreetings', { changes: [{ op: 'change', index: 1, text: 'B2' }] })
        const plan: ListPlanners = {
            lore: planLore,
            regex: planRegex,
            greetings: (list, changes) => {
                const planned = planGreetings(list, changes)
                if (planned.ok) planned.steps[0] = { ...planned.steps[0], hint: planned.steps[0].hint + 1 }
                return planned
            },
        }
        const { service: counted, calls } = proxied(service, {})
        expect(await direct(counted, proposal, plan)).toEqual({ kind: 'failed' })
        expect(calls.greetingEdit).toBe(0)
        expect(live().alternateGreetings).toEqual(['A', 'B', 'C'])
        expect(doneIds(service)).toEqual([])
    })

    test('T-A12(d) greetings: a wrong destination is caught before the next step writes on top of it', async () => {
        const { service } = build()
        install(fresh({ alternateGreetings: ['A', 'B', 'C', 'D'] }))
        const proposal = proposalFor('alternateGreetings', { changes: [{ op: 'move', index: 0, before: 3 }, { op: 'change', index: 1, text: 'B2' }] })
        const plan: ListPlanners = {
            lore: planLore,
            regex: planRegex,
            greetings: (list, changes) => {
                const planned = planGreetings(list, changes)
                if (planned.ok) {
                    expect(planned.steps[0].to).toBe(2)
                    planned.steps[0] = { ...planned.steps[0], to: 3 }
                }
                return planned
            },
        }
        const { service: counted, calls } = proxied(service, {})
        expect(await direct(counted, proposal, plan)).toEqual({ kind: 'failed' })
        expect(calls.greetingMove).toBe(1)
        expect(calls.greetingEdit).toBe(0)
        expect(live().alternateGreetings).toEqual(['A', 'B', 'C', 'D'])
        expect(doneIds(service)).toEqual([])
    })

    /** A planner whose regex plan reports a wrong hint for one step. */
    const wrongRegexHint = (step: number, by: number): ListPlanners => ({
        lore: planLore,
        regex: (rows, changes) => {
            const planned = planRegex(rows, changes)
            if (planned.ok) planned.steps[step] = { ...planned.steps[step], hint: planned.steps[step].hint + by }
            return planned
        },
        greetings: planGreetings,
    })

    test('T-A12(e) regex: a wrong hint still lands a delete and a move of a script that has no twin', async () => {
        const { service } = build()
        install(fresh({ customscript: scriptRows(4) }))
        const deleted = proposalFor('customscript', { changes: [{ op: 'delete', index: 2, name: 'S2' }] })
        expect((await direct(service, deleted, wrongRegexHint(0, 1))).kind).toBe('applied')
        expect(comments(live().customscript)).toEqual(['S0', 'S1', 'S3'])

        install(fresh({ customscript: scriptRows(4) }))
        const moved = proposalFor('customscript', { changes: [{ op: 'move', index: 1, name: 'S1', before: 3 }] })
        expect((await direct(service, moved, wrongRegexHint(0, 1))).kind).toBe('applied')
        expect(comments(live().customscript)).toEqual(['S0', 'S2', 'S1', 'S3'])
    })

    test('T-A12(f) regex: a wrong hint on a script that has a twin lands on no other row, and the proposal fails whole', async () => {
        const { service } = build()
        install(fresh({ customscript: [script(0), script(1), script(0), script(3)] }))
        const original = plain(live().customscript)
        const proposal = proposalFor('customscript', { changes: [{ op: 'delete', index: 0, name: 'S0' }, { op: 'change', index: 2, name: 'S0', out: 'new' }] })
        const { service: counted, calls } = proxied(service, {})
        expect(await direct(counted, proposal, wrongRegexHint(1, -1))).toEqual({ kind: 'failed' })
        expect(calls.objEdit).toBe(2)
        expect(plain(live().customscript)).toEqual(original)
        expect(doneIds(service)).toEqual([])
    })

    test('T-A13 a regex move that lands on the wrong row is caught by the verify step', async () => {
        const { service } = build()
        install(fresh({ customscript: scriptRows(5) }))
        const original = plain(live().customscript)
        const proposal = proposalFor('customscript', { changes: [{ op: 'move', index: 1, name: 'S1', before: 3 }] })
        const plan: ListPlanners = {
            lore: planLore,
            regex: (rows, changes) => {
                const planned = planRegex(rows, changes)
                if (planned.ok) {
                    expect(planned.steps[0].to).toBe(2)
                    planned.steps[0] = { ...planned.steps[0], to: 3 }
                }
                return planned
            },
            greetings: planGreetings,
        }
        expect(await direct(service, proposal, plan)).toEqual({ kind: 'failed' })
        expect(plain(live().customscript)).toEqual(original)
        expect(doneIds(service)).toEqual([])
    })
})

describe('a planner or a reader that fails, and a row the read can no longer find', () => {
    const failing = (change: number): ListPlanners => ({
        lore: () => ({ ok: false, change, error: 'injected' }),
        regex: () => ({ ok: false, change, error: 'injected' }),
        greetings: () => ({ ok: false, change, error: 'injected' }),
    })

    test('T-A19 a planner that fails at apply answers stale and names the change it failed on', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(3), customscript: scriptRows(3), alternateGreetings: ['A', 'B', 'C'] }))
        const lore = proposalFor('globalLore', { changes: [{ op: 'delete', index: 0, name: 'E0' }, { op: 'delete', index: 1, name: 'E1' }] })
        const regex = proposalFor('customscript', { changes: [{ op: 'delete', index: 0, name: 'S0' }, { op: 'delete', index: 1, name: 'S1' }] })
        const greetings = proposalFor('alternateGreetings', { changes: [{ op: 'delete', index: 0 }, { op: 'delete', index: 1 }] })
        const { service: counted, calls } = proxied(service, {})
        expect(await direct(counted, lore, failing(2))).toEqual({ kind: 'stale', labels: [lore.changes[1].label] })
        expect(await direct(counted, regex, failing(2))).toEqual({ kind: 'stale', labels: [regex.changes[1].label] })
        expect(await direct(counted, greetings, failing(2))).toEqual({ kind: 'stale', labels: [language.altGreet] })
        expect(calls.objEdit + calls.greetingDelete).toBe(0)
        expect(doneIds(service)).toEqual([])
    })

    test('T-A20 a reader or a planner that throws before the first write answers failed', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(2), alternateGreetings: ['A', 'B'] }))
        const lore = proposalFor('globalLore', { changes: [{ op: 'delete', index: 0, name: 'E0' }] })
        const greetings = proposalFor('alternateGreetings', { changes: [{ op: 'delete', index: 0 }] })
        await ready(service)
        const resolved = resolveLiveTarget(A)
        if (resolved.ok === false) throw new Error('not selected')
        const reader = createLiveReader(resolved.target)
        const throwing: LiveReader = { ...reader, objList: () => { throw new Error('unreadable') }, greetings: () => { throw new Error('unreadable') } }
        const deps = { service, owner: A, run: runIrisTransaction, banner: null, studioReachable: true }
        expect(applyListProposal(lore, { ...deps, reader: throwing })).toEqual({ kind: 'failed' })
        expect(applyListProposal(greetings, { ...deps, reader: throwing })).toEqual({ kind: 'failed' })
        const explodes: ListPlanners = { lore: () => { throw new Error('planner') }, regex: planRegex, greetings: () => { throw new Error('planner') } }
        expect(applyListProposal(lore, { ...deps, reader, plan: explodes })).toEqual({ kind: 'failed' })
        expect(applyListProposal(greetings, { ...deps, reader, plan: explodes })).toEqual({ kind: 'failed' })
        expect(comments(live().globalLore)).toEqual(['E0', 'E1'])
        expect(live().alternateGreetings).toEqual(['A', 'B'])
        expect(doneIds(service)).toEqual([])
    })

    test('T-A21 two adds of one proposal land with two different ids', async () => {
        const { service } = build()
        install(fresh({ globalLore: loreRows(1) }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'add', comment: 'N1' }, { op: 'add', comment: 'N2' }] })
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('applied')
        const rows = live().globalLore as Row[]
        expect(comments(rows)).toEqual(['E0', 'N1', 'N2'])
        expect(typeof rows[1].id).toBe('string')
        expect(typeof rows[2].id).toBe('string')
        expect(rows[1].id).not.toBe(rows[2].id)
    })

    test('T-A22 an id that a second entry came to hold after the proposal does not move the change to the first holder', async () => {
        const { service } = build()
        install(fresh({ globalLore: [entry(0), entry(1, { id: 'u1' }), entry(2)] }))
        const proposal = proposalFor('globalLore', { changes: [{ op: 'change', index: 1, name: 'E1', content: 'new' }] })
        ;(live().globalLore as Row[])[0].id = 'u1'
        await service.whenReady(A)
        expect((await run(service, proposal)).kind).toBe('applied')
        expect((live().globalLore as Row[]).map((row) => row.content)).toEqual(['c0', 'new', 'c2'])
    })

    test('T-A23 a regex move whose anchor script was edited after the proposal is stale: it is never moved to the end instead', async () => {
        const { service } = build()
        install(fresh({ customscript: scriptRows(4) }))
        const proposal = proposalFor('customscript', { changes: [{ op: 'move', index: 1, name: 'S1', before: 3 }] })
        ;(live().customscript as Row[])[3].out = 'user'
        await service.whenReady(A)
        expect(await run(service, proposal)).toEqual({ kind: 'stale', labels: [proposal.changes[0].label] })
        expect(comments(live().customscript)).toEqual(['S0', 'S1', 'S2', 'S3'])
        expect(service.view(A).done).toHaveLength(0)
    })
})

describe('the open step', () => {
    test('D2 (diagnostic) two edits of one greeting within a second are one step on this base', async () => {
        const { service } = build()
        install(fresh({ alternateGreetings: ['A', 'B'] }))
        await ready(service)
        expect(service.greetingEdit(A, 1, 'x').ok).toBe(true)
        expect(service.greetingEdit(A, 1, 'y').ok).toBe(true)
        expect(service.view(A).done).toHaveLength(1)
    })

    test('T-A7(a) a user step still open in the greeting is not merged into by the apply', async () => {
        const { service } = build()
        install(fresh({ alternateGreetings: ['A', 'B'] }))
        await ready(service)
        expect(service.greetingEdit(A, 1, 'user').ok).toBe(true)
        const proposal = proposalFor('alternateGreetings', { changes: [{ op: 'change', index: 1, text: 'iris' }] })
        expect((await run(service, proposal)).kind).toBe('applied')
        expect(service.view(A).done).toHaveLength(2)
        expect(service.undo(A).ok).toBe(true)
        expect(live().alternateGreetings).toEqual(['A', 'user'])
    })

    test('T-A7(b) typing in the greeting right after the apply is not merged into the Iris step', async () => {
        const { service, clock } = build()
        install(fresh({ alternateGreetings: ['A', 'B'] }))
        const proposal = proposalFor('alternateGreetings', { changes: [{ op: 'change', index: 1, text: 'iris' }] })
        await ready(service)
        expect((await run(service, proposal)).kind).toBe('applied')
        clock.set(1100)
        expect(service.greetingEdit(A, 1, 'later').ok).toBe(true)
        expect(service.view(A).done).toHaveLength(2)
        expect(service.undo(A).ok).toBe(true)
        expect(live().alternateGreetings).toEqual(['A', 'iris'])
    })
})
