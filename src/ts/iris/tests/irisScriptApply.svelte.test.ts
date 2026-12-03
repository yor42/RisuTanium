// @vitest-environment jsdom
/**
 * Applying an Iris script proposal over the real owner history service, the real setters, the real save marks and a
 * store double. A proxy service passed through `loadService` forces refusals, throws and recorded options. The
 * proposals are built by the real `snapshotScriptProposal` over the live character, and ticked through the real review
 * mutators only.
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

import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { character } from 'src/ts/storage/database.svelte'
import { buildEventType, buildLuaEdit, buildLuaPopupClose, buildV1Field, triggerLuaKey, triggerRowRef } from 'src/ts/studio/edit/triggerOps'
import { v1EffectTypeTemplate } from 'src/ts/studio/edit/triggerTemplates'
import { v2DefaultEffect } from 'src/ts/studio/edit/triggerV2Defaults'
import { EVENT, HEADER, LUA_ROW, V1, type Row } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { canonicalJson } from 'src/ts/studio/history/objectListOps'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { bindStudioCharacterWhileClosed, resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { studioSwitch } from 'src/ts/studio/studioSwitch.svelte'
import { applyIrisProposal, runIrisTransaction, type IrisApplyOutcome } from '../irisApply'
import type { IrisAnyProposal } from '../irisProposal'
import type { IrisScriptProposal } from '../irisScriptKind'
import { IRIS_MAX_CHARS } from '../irisDialogue'
import { parseScriptArgs, snapshotScriptProposal } from '../irisScriptProposal'
import { createScriptReview, markFullOpened, setTicked } from '../irisScriptReview.svelte'

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

const characters = (): Record<string, unknown>[] => DBState.db.characters as unknown as Record<string, unknown>[]
const live = (index = 0): Record<string, unknown> => characters()[index]
const list = (): Row[] => live().triggerscript as Row[]
const canon = (value: unknown): string => canonicalJson(value) ?? ''

function fresh(chaId: string, triggerscript: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', creatorNotes: '', alternateGreetings: [], chats: [], chatPage: 0, triggerscript, ...extra }
}

const SET = (): Row => v2DefaultEffect('v2SetVar') as unknown as Row
const RUN = (target: string): Row => ({ type: 'v2RunTrigger', indent: 0, target })
const v2Rows = (): Row[] => [HEADER(), EVENT('E1'), EVENT('E2'), EVENT('E3'), EVENT('E4'), EVENT('E5')]
const v1Rows = (): Row[] => [V1('R0'), V1('R1'), V1('R2'), V1('R3'), V1('R4')]
const luaRows = (): Row[] => [
    { ...LUA_ROW(), effect: [{ type: 'triggerlua', code: 'print(1)' }, { type: 'setvar', var: 'a', value: 'b', operator: '=' }] },
    V1('R1'), V1('R2'), V1('R3'), V1('R4'),
]
const body = (comment: string, type: string, effect: unknown[] = []): Record<string, unknown> => ({ comment, type, conditions: [], effect })

function build(): OwnerHistoryService {
    return createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => studioScreen.visitId,
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
    })
}

function proposalOf(args: unknown, index = 0): IrisScriptProposal {
    const target = live(index) as unknown as character
    const parsed = parseScriptArgs(args, { chaId: target.chaId, name: target.name })
    if (parsed.ok === false) {
        throw new Error(parsed.error)
    }
    const snapshot = snapshotScriptProposal(target, parsed.parsed)
    if (snapshot.ok === false) {
        throw new Error(snapshot.error)
    }
    return snapshot.proposal
}

/** Opens every long change and ticks the box, through the review's own mutators. */
function ticked(p: IrisScriptProposal): IrisScriptProposal {
    createScriptReview(p)
    for (const change of p.changes) {
        markFullOpened(p, change.id)
    }
    if (!setTicked(p, true)) {
        throw new Error('could not tick')
    }
    return p
}

const run = (service: OwnerHistoryService, p: IrisAnyProposal, isLive: () => boolean = () => true): Promise<IrisApplyOutcome> =>
    applyIrisProposal(p, isLive, { loadService: async () => service })

const doneIds = (service: OwnerHistoryService): string[] => service.view(A).done.map((step) => step.id)
const deletedIds = (service: OwnerHistoryService): string[] => service.view(A).deleted.map((item) => item.id)
const undoAll = (service: OwnerHistoryService, times: number): void => {
    for (let i = 0; i < times; i++) {
        expect(service.undo(A).ok).toBe(true)
    }
}

/** A service whose `objEdit` refuses or throws on its `at`-th call, after the real write when `after` is set. */
function failing(service: OwnerHistoryService, at: number, mode: 'refuse' | 'throwAfter', calls: { n: number } = { n: 0 }): OwnerHistoryService {
    return {
        ...service,
        objEdit: (owner, builder, options) => {
            calls.n += 1
            if (calls.n !== at) {
                return service.objEdit(owner, builder, options)
            }
            if (mode === 'refuse') {
                return { ok: false, reason: 'precondition' }
            }
            service.objEdit(owner, builder, options)
            throw new Error('notification failed after landing')
        },
    }
}

beforeEach(() => {
    h.marks = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    DBState.db.characters = [fresh('A', v2Rows(), { name: 'Alice' })] as unknown as typeof DBState.db.characters
    selIdState.selId = 0
    studioSwitch.enabled = true
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    studioSwitch.enabled = false
})

describe('the confirmation gate', () => {
    test('T1a an unticked proposal gives failed with no objEdit and the list unchanged', async () => {
        const service = build()
        let calls = 0
        const counting: OwnerHistoryService = { ...service, objEdit: (owner, builder, options) => { calls += 1; return service.objEdit(owner, builder, options) } }
        const before = canon(list())
        const proposal = proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] })
        expect(await run(counting, proposal)).toEqual({ kind: 'failed' })
        expect(calls).toBe(0)
        expect(canon(list())).toBe(before)
        expect(doneIds(service)).toEqual([])
    })

    test('T1a a card that was never given a record, and an unlocked-but-unticked one, apply nothing', async () => {
        const service = build()
        const proposal = proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] })
        createScriptReview(proposal)
        expect(await run(service, proposal)).toEqual({ kind: 'failed' })
        expect(doneIds(service)).toEqual([])
    })

    test('T1d a caller cannot assert the confirmation: extra confirmed dependencies on an unticked proposal write nothing', async () => {
        const { applyScriptProposal } = await import('../irisScriptApply')
        const { createLiveReader, resolveLiveTarget } = await import('src/ts/studio/edit/studioSetters')
        const service = build()
        expect(bindStudioCharacterWhileClosed('A')).toBe(true)
        await service.whenReady(A)
        const resolved = resolveLiveTarget(A)
        if (!resolved.ok) {
            throw new Error('the open character did not resolve')
        }
        let calls = 0
        const deps = {
            service: { ...service, objEdit: (...args: Parameters<OwnerHistoryService['objEdit']>) => { calls += 1; return service.objEdit(...args) } },
            owner: A,
            reader: createLiveReader(resolved.target),
            run: runIrisTransaction,
            banner: null,
            studioReachable: false,
            confirmed: true,
            confirmation: true,
            riskyConfirm: true,
        }
        const proposal = proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] })
        const before = canon(list())
        expect(applyScriptProposal(proposal, deps as never)).toEqual({ kind: 'failed' })
        createScriptReview(proposal)
        expect(applyScriptProposal(proposal, deps as never)).toEqual({ kind: 'failed' })
        expect(calls).toBe(0)
        expect(canon(list())).toBe(before)
        // Control: the same dependencies do write once the card's own tick exists, so the refusals above came from the gate.
        const real = ticked(proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] }))
        expect(applyScriptProposal(real, deps as never).kind).toBe('applied')
        expect(calls).toBeGreaterThan(0)
    })

    test('T1b a second apply of the same proposal object gives failed and writes nothing', async () => {
        const service = build()
        const proposal = ticked(proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] }))
        expect((await run(service, proposal)).kind).toBe('applied')
        const after = canon(list())
        const steps = doneIds(service)
        expect(await run(service, proposal)).toEqual({ kind: 'failed' })
        expect(canon(list())).toBe(after)
        expect(doneIds(service)).toEqual(steps)
    })

    test('T1c a change of another kind inside a script proposal gives failed with no write', async () => {
        const service = build()
        const proposal = proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] })
        const foreign = { ...proposal, changes: [{ ...proposal.changes[0], kind: 'field' }] } as unknown as IrisScriptProposal
        ticked(foreign)
        const before = canon(list())
        expect(await run(service, foreign)).toEqual({ kind: 'failed' })
        expect(canon(list())).toBe(before)
        expect(doneIds(service)).toEqual([])
    })

    test('T1 the confirmation of a proposal copy is not the original\'s', async () => {
        const service = build()
        const original = ticked(proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] }))
        const copy: IrisScriptProposal = { ...original }
        expect(await run(service, copy)).toEqual({ kind: 'failed' })
        expect((await run(service, original)).kind).toBe('applied')
    })

    test('S6 another open character, and a duplicated id, are refused as the wrong character before the tick is read', async () => {
        const service = build()
        DBState.db.characters = [fresh('A', v2Rows(), { name: 'Alice' }), fresh('B', v2Rows())] as unknown as typeof DBState.db.characters
        const proposal = ticked(proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] }))
        selIdState.selId = 1
        expect(await run(service, proposal)).toEqual({ kind: 'wrong-character' })
        expect(canon(list())).toBe(canon(v2Rows()))
        selIdState.selId = 0
        expect((await run(service, proposal)).kind).toBe('applied')
        DBState.db.characters = [fresh('A', v2Rows(), { name: 'Alice' }), fresh('A', v2Rows(), { name: 'Twin' })] as unknown as typeof DBState.db.characters
        const twin = ticked(proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] }))
        expect(await run(service, twin)).toEqual({ kind: 'wrong-character' })
    })

    test('a card that is no longer live is discarded and writes nothing', async () => {
        const service = build()
        const proposal = ticked(proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] }))
        expect(await run(service, proposal, () => false)).toEqual({ kind: 'discarded' })
        expect(doneIds(service)).toEqual([])
    })
})

describe('a landed apply', () => {
    test('T6 writes only objEdit, never editField or a confirmed option, and no low level flag changes', async () => {
        const service = build()
        const options: unknown[] = []
        const spy: OwnerHistoryService = {
            ...service,
            editField: () => { throw new Error('editField must not be called') },
            editValue: () => { throw new Error('editValue must not be called') },
            objEdit: (owner, builder, option) => { options.push(option); return service.objEdit(owner, builder, option) },
        }
        const rows = v2Rows()
        rows[1] = { ...EVENT('E1'), lowLevelAccess: true }
        live().triggerscript = rows
        live().lowLevelAccess = false
        const outcome = await run(spy, ticked(proposalOf({ edit: [{ index: 1, trigger: body('E1b', 'manual', [SET()]) }, { index: 2, trigger: body('E2', 'input') }] })))
        expect(outcome.kind).toBe('applied')
        expect(options.length).toBeGreaterThan(0)
        for (const option of options) {
            expect(Object.hasOwn(option as object, 'confirmed')).toBe(false)
        }
        expect(list()[1].lowLevelAccess).toBe(true)
        expect(list()[2].lowLevelAccess).toBeUndefined()
        expect(live().lowLevelAccess).toBe(false)
    })

    test('S1 a Lua edit lands one step with a null coalesce key, and Undo restores the code', async () => {
        live().triggerscript = luaRows()
        const service = build()
        const outcome = await run(service, ticked(proposalOf({ lua: 'print(2)' })))
        expect(outcome).toMatchObject({ kind: 'applied', studioReachable: true })
        expect(doneIds(service)).toHaveLength(1)
        expect((list()[0].effect as Row[])[0].code).toBe('print(2)')
        expect((list()[0].effect as Row[])[1]).toEqual({ type: 'setvar', var: 'a', value: 'b', operator: '=' })
        expect(service.undo(A).ok).toBe(true)
        expect((list()[0].effect as Row[])[0].code).toBe('print(1)')
    })

    test('T13 typing in the Studio Lua field after an Iris edit is a step of its own, and Studio closed lands the step', async () => {
        live().triggerscript = luaRows()
        const service = build()
        expect(studioScreen.open).toBe(false)
        const keys: (string | null | undefined)[] = []
        const spy: OwnerHistoryService = {
            ...service,
            objEdit: (owner, builder, options) => service.objEdit(owner, (id, reader) => {
                const built = builder(id, reader)
                keys.push(built.ok ? built.coalesceKey : undefined)
                return built
            }, options),
        }
        await run(spy, ticked(proposalOf({ lua: 'print(2)' })))
        expect(keys).toEqual([null])
        const typing = buildLuaEdit('print(3)', triggerLuaKey('token'))
        expect(service.objEdit(A, typing.build).ok).toBe(true)
        expect(doneIds(service)).toHaveLength(2)
        undoAll(service, 1)
        expect((list()[0].effect as Row[])[0].code).toBe('print(2)')
    })

    test('T12 a V2 card lands in order: the edit, the deletes from the last, the add; Undo x4 gives the start; Restore brings the deletes back', async () => {
        const service = build()
        const start = canon(list())
        const proposal = ticked(proposalOf({
            add: [body('N1', 'manual', [SET()])],
            delete: [2, 3],
            edit: [{ index: 4, trigger: body('E4x', 'manual', [SET()]) }],
        }))
        expect(proposal.changes.map((change) => change.op)).toEqual(['edit', 'delete', 'delete', 'add'])
        const outcome = await run(service, proposal)
        expect(outcome.kind).toBe('applied')
        expect(doneIds(service)).toHaveLength(4)
        expect(list().map((row) => row.comment)).toEqual(['', 'E1', 'E4x', 'E5', 'N1'])
        expect(deletedIds(service)).toHaveLength(2)
        expect(service.view(A).done.map((step) => step.label)).toMatchObject([
            { kind: 'obj', action: 'edit' }, { kind: 'obj', action: 'delete' }, { kind: 'obj', action: 'delete' }, { kind: 'obj', action: 'add' },
        ])
        undoAll(service, 4)
        expect(canon(list())).toBe(start)
    })

    test('T12 a V2 delete is restorable from the deleted items with its span, and a V1 card does the same', async () => {
        const service = build()
        expect((await run(service, ticked(proposalOf({ delete: [2] })))).kind).toBe('applied')
        const items = service.view(A).deleted
        expect(items).toHaveLength(1)
        expect(service.restoreDeleted(A, items[0].id).ok).toBe(true)
        expect(list().map((row) => row.comment)).toContain('E2')

        live().triggerscript = v1Rows()
        const v1 = build()
        const outcome = await run(v1, ticked(proposalOf({
            add: [body('N1', 'start')],
            delete: [1, 2],
            edit: [{ index: 3, trigger: body('R3x', 'output', [{ ...v1EffectTypeTemplate('setvar') }]) }],
        })))
        expect(outcome.kind).toBe('applied')
        expect(list().map((row) => row.comment)).toEqual(['R0', 'R3x', 'R4', 'N1'])
        expect(v1.view(A).deleted).toHaveLength(2)
        undoAll(v1, 4)
        expect(canon(list())).toBe(canon(v1Rows()))
    })

    test('T12 a V1 card that deletes every row and adds one applies, one step per operation, and Undo restores the list exactly', async () => {
        const run1 = async (rows: Row[], p: IrisScriptProposal, steps: number): Promise<void> => {
            live().triggerscript = rows
            const service = build()
            const start = canon(list())
            const outcome = await run(service, ticked(p))
            expect(outcome.kind).toBe('applied')
            expect(list().map((row) => row.comment)).toEqual(['N'])
            expect(doneIds(service)).toHaveLength(steps)
            undoAll(service, steps)
            expect(canon(list())).toBe(start)
        }
        live().triggerscript = [V1('R0')]
        await run1([V1('R0')], proposalOf({ delete: [0], add: [body('N', 'start')] }), 2)
        live().triggerscript = v1Rows().slice(0, 4)
        await run1(v1Rows().slice(0, 4), proposalOf({ delete: [0, 1, 2, 3], add: [body('N', 'start')] }), 5)
    })

    test('T12L a Lua card (code, edit row 3, delete rows 1 and 2) lands 4 steps, row 0 keeps its extra effects, nothing is listed as deleted', async () => {
        live().triggerscript = luaRows()
        const service = build()
        const start = canon(list())
        const row0: Row = JSON.parse(JSON.stringify(list()[0]))
        const proposal = ticked(proposalOf({
            lua: 'print(9)',
            edit: [{ index: 3, trigger: body('R3x', 'start', [{ ...v1EffectTypeTemplate('setvar') }]) }],
            delete: [1, 2],
        }))
        expect(proposal.changes.map((change) => change.op)).toEqual(['lua', 'edit', 'delete', 'delete'])
        const outcome = await run(service, proposal)
        expect(outcome.kind).toBe('applied')
        expect(doneIds(service)).toHaveLength(4)
        expect(list().map((row) => row.comment)).toEqual(['', 'R3x', 'R4'])
        expect(deletedIds(service)).toEqual([])
        expect(canon({ ...list()[0], effect: [{ ...(list()[0].effect as Row[])[0], code: 'print(1)' }, ...(list()[0].effect as Row[]).slice(1)] })).toBe(canon(row0))
        expect(list()[0].comment).toBe(row0.comment)
        undoAll(service, 4)
        expect(canon(list())).toBe(start)
    })

    test('S3 the stored keys of an edited row, a row lowLevelAccess included, are kept', async () => {
        live().triggerscript = [...v1Rows().slice(0, 1), { ...V1('R1'), extraKey: { keep: [1] } }]
        const service = build()
        await run(service, ticked(proposalOf({ edit: [{ index: 1, trigger: body('R1x', 'start', [{ ...v1EffectTypeTemplate('setvar') }]) }] })))
        expect(list()[1].extraKey).toEqual({ keep: [1] })
        expect(list()[1].comment).toBe('R1x')
    })
})

describe('a stale apply writes nothing', () => {
    const edit = (): IrisScriptProposal => proposalOf({ edit: [{ index: 2, trigger: body('E2', 'manual', [SET()]) }] })

    async function stale(p: IrisScriptProposal): Promise<void> {
        const service = build()
        const before = canon(list())
        const outcome = await run(service, ticked(p))
        expect(outcome.kind).toBe('stale')
        expect(canon(list())).toBe(before)
        expect(doneIds(service)).toEqual([])
    }

    test('T9a the target row changed', async () => {
        const p = edit()
        list()[2].comment = 'changed elsewhere'
        await stale(p)
    })

    test('T9b a row inserted above the target', async () => {
        const p = edit()
        list().splice(1, 0, EVENT('new'))
        await stale(p)
    })

    test('T9c a V2 list that became V1 with the target row identical', async () => {
        const p = edit()
        list()[0] = { ...list()[0], effect: [{ type: 'setvar', var: '', value: '', operator: '=' }] }
        await stale(p)
    })

    test('T9d the Lua code changed under a lua card', async () => {
        live().triggerscript = luaRows()
        const p = proposalOf({ lua: 'print(2)' })
        ;(list()[0].effect as Row[])[0].code = 'someone else'
        await stale(p)
    })

    test('T9e a row-operation-only Lua card whose head became triggercode, and the lua variant', async () => {
        live().triggerscript = luaRows()
        const rowsOnly = proposalOf({ delete: [2] })
        ;(list()[0].effect as Row[])[0].type = 'triggercode'
        await stale(rowsOnly)
        live().triggerscript = luaRows()
        const withCode = proposalOf({ lua: 'print(2)' })
        ;(list()[0].effect as Row[])[0].type = 'triggercode'
        await stale(withCode)
    })

    test('T9f the list emptied before an add-only V1 card', async () => {
        live().triggerscript = v1Rows()
        const p = proposalOf({ add: [body('N', 'start')] })
        live().triggerscript = []
        await stale(p)
    })

    test('T9i a forged card whose new text is over the size cap fails with no write, though the list is unchanged', async () => {
        const service = build()
        const original = proposalOf({ edit: [{ index: 1, trigger: body('E1', 'manual', [SET()]) }] })
        const forged = { ...original, changes: [{ ...original.changes[0], afterText: 'x'.repeat(IRIS_MAX_CHARS + 1) }] } as unknown as IrisScriptProposal
        ticked(forged)
        const before = canon(list())
        expect(await run(service, forged)).toEqual({ kind: 'failed' })
        expect(canon(list())).toBe(before)
        expect(doneIds(service)).toEqual([])
    })

    test('T9g a rename caller added after the card was made', async () => {
        const p = proposalOf({ edit: [{ index: 1, trigger: body('Renamed', 'manual') }] })
        list().push(EVENT('Caller', [RUN('E1')]))
        await stale(p)
    })

    test('T9h an untargeted V2 event deleted elsewhere, so the card would remove the last one', async () => {
        const p = proposalOf({ delete: [1, 2, 3, 4] })
        list().pop()
        await stale(p)
    })

    test('T9L the Low Level Access switch flipped after the card was made', async () => {
        live().lowLevelAccess = false
        const p = edit()
        live().lowLevelAccess = true
        await stale(p)
    })

    test('T9L a stored truthy string counts as on in both the card and the apply', async () => {
        live().lowLevelAccess = '1'
        const p = edit()
        expect(p.script.lowLevel).toBe(true)
        const service = build()
        expect((await run(service, ticked(p))).kind).toBe('applied')
    })

    test('T9 the labels of the changed rows are named', async () => {
        const p = proposalOf({ edit: [{ index: 2, trigger: body('E2', 'manual', [SET()]) }, { index: 3, trigger: body('E3', 'manual', [SET()]) }] })
        list()[3].comment = 'moved'
        const outcome = await run(build(), ticked(p))
        expect(outcome).toEqual({ kind: 'stale', labels: [p.changes[1].label] })
    })
})

describe('all or nothing', () => {
    const cardOf = (): IrisScriptProposal => proposalOf({
        edit: [{ index: 1, trigger: body('E1x', 'manual', [SET()]) }, { index: 2, trigger: body('E2x', 'manual', [SET()]) }],
        delete: [4],
    })

    for (const at of [1, 2, 3]) {
        test(`T8 a refusal at objEdit ${at} gives failed with the list and the history as before`, async () => {
            const service = build()
            const before = canon(list())
            const steps = doneIds(service)
            const outcome = await run(failing(service, at, 'refuse'), ticked(cardOf()))
            expect(outcome).toEqual({ kind: 'failed' })
            expect(canon(list())).toBe(before)
            expect(doneIds(service)).toEqual(steps)
            expect(deletedIds(service)).toEqual([])
        })

        test(`T8 a throw after objEdit ${at} landed gives failed with the list and the history as before`, async () => {
            const service = build()
            const before = canon(list())
            const steps = doneIds(service)
            const outcome = await run(failing(service, at, 'throwAfter'), ticked(cardOf()))
            expect(outcome).toEqual({ kind: 'failed' })
            expect(canon(list())).toBe(before)
            expect(doneIds(service)).toEqual(steps)
            expect(deletedIds(service)).toEqual([])
        })
    }

    test('T8 a refused undo leaves operations 1..k and says exactly those', async () => {
        const service = build()
        const proposal = ticked(cardOf())
        const stubborn: OwnerHistoryService = { ...failing(service, 3, 'refuse'), undo: () => ({ ok: false, reason: 'precondition' }) }
        const outcome = await run(stubborn, proposal)
        expect(outcome).toEqual({ kind: 'partial', labels: [proposal.changes[0].label, proposal.changes[1].label], studioReachable: true })
        expect(list().map((row) => row.comment)).toEqual(['', 'E1x', 'E2x', 'E3', 'E4', 'E5'])
    })

    test('T8 a V1 card and a V2 card whose delete landed before a failing add leave the deleted items as before', async () => {
        const v2 = build()
        const card2 = ticked(proposalOf({ delete: [2], add: [body('N', 'manual')] }))
        expect(await run(failing(v2, 2, 'refuse'), card2)).toEqual({ kind: 'failed' })
        expect(deletedIds(v2)).toEqual([])
        expect(list().map((row) => row.comment)).toEqual(['', 'E1', 'E2', 'E3', 'E4', 'E5'])

        live().triggerscript = v1Rows()
        const v1 = build()
        const card1 = ticked(proposalOf({ delete: [1], add: [body('N', 'start')] }))
        expect(await run(failing(v1, 2, 'refuse'), card1)).toEqual({ kind: 'failed' })
        expect(deletedIds(v1)).toEqual([])
        expect(canon(list())).toBe(canon(v1Rows()))
    })
})

describe('the Studio form after an Iris apply', () => {
    test('T15 a ref taken before the apply is refused changedElsewhere afterwards, and so is the Lua popup close', async () => {
        const service = build()
        const rows = list()
        const taken = triggerRowRef(rows, 1)
        if (taken === null) {
            throw new Error('no ref')
        }
        await run(service, ticked(proposalOf({ edit: [{ index: 1, trigger: body('E1x', 'manual', [SET()]) }] })))
        const op = buildEventType(taken, 'input')
        expect(service.objEdit(A, op.build).ok).toBe(false)
        expect(op.refusal()).toBe('changedElsewhere')

        live().triggerscript = luaRows()
        const luaService = build()
        const row0 = list()[0]
        const open = { anchor: 0, effects: row0.effect as never, code: 'print(1)' }
        const anchored = triggerRowRef(list(), 0)
        if (anchored === null) {
            throw new Error('no lua ref')
        }
        await run(luaService, ticked(proposalOf({ lua: 'print(2)' })))
        const close = buildLuaPopupClose({ ...open, anchor: anchored.anchor }, 'print(3)', triggerLuaKey('t'))
        expect(luaService.objEdit(A, close.build).ok).toBe(false)
        expect(close.refusal()).toBe('changedElsewhere')
        const field = buildV1Field({ index: 1, anchor: 1 }, 'comment', 'x')
        expect(luaService.objEdit(A, field.build).ok).toBe(false)
    })

    test('D1 the service lands buildLuaEdit with no confirmed option and no risky confirmation', async () => {
        live().triggerscript = luaRows()
        const service = build()
        await service.whenReady(A)
        studioScreen.chaId = 'A'
        expect(service.objEdit(A, buildLuaEdit('x', 'k').build).ok).toBe(true)
    })
})
