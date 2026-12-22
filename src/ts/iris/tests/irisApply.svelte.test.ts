// @vitest-environment jsdom
/**
 * Applying an Iris proposal over the real owner history service, the real setters, the real save marks and a store
 * double. A proxy service passed through `loadService` forces refusals, throws, a foreign step and recorded options.
 * The proposals are built by the real `snapshotProposal` over the live character, as the propose tool builds them.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0, listApplies: 0, scriptApplies: 0 }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
// The two apply modules run for real; the wrappers only count which branch of the dispatch reached them.
vi.mock('../irisListApply', async (original) => {
    const real = await original<typeof import('../irisListApply')>()
    return { ...real, applyListProposal: (...args: Parameters<typeof real.applyListProposal>) => { h.listApplies += 1; return real.applyListProposal(...args) } }
})
vi.mock('../irisScriptApply', async (original) => {
    const real = await original<typeof import('../irisScriptApply')>()
    return { ...real, applyScriptProposal: (...args: Parameters<typeof real.applyScriptProposal>) => { h.scriptApplies += 1; return real.applyScriptProposal(...args) } }
})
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

import { language } from 'src/lang'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { character } from 'src/ts/storage/database.svelte'
import { notesLanguages, withLanguageBody } from 'src/ts/studio/edit/creatorNotesLanguages'
import { createOwnerHistoryService, type OwnerHistoryService, type StudioResult } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { historyBannerText } from 'src/ts/studio/history/studioHistoryService.svelte'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { studioSwitch } from 'src/ts/studio/studioSwitch.svelte'
import { applyIrisProposal, type IrisApplyOutcome } from '../irisApply'
import { parseProposalArgs, snapshotProposal, type IrisProposal } from '../irisProposal'

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const NOTES = withLanguageBody(withLanguageBody('', 'en', 'EN body'), 'ko', 'ko body')

const characters = (): Record<string, unknown>[] => DBState.db.characters as unknown as Record<string, unknown>[]
const live = (index = 0): Record<string, unknown> => characters()[index]

function fresh(chaId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: NOTES, alternateGreetings: [], chats: [], chatPage: 0, ...extra }
}

function build(claim = createClaimDouble()): { service: OwnerHistoryService, claim: ReturnType<typeof createClaimDouble> } {
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim,
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => studioScreen.visitId,
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
    })
    return { service, claim }
}

function proposalFor(args: unknown, index = 0): IrisProposal {
    const target = live(index) as unknown as character
    const parsed = parseProposalArgs(args, { chaId: target.chaId, name: target.name })
    if ('error' in parsed) {
        throw new Error(parsed.error)
    }
    const snapshot = snapshotProposal(target, parsed.parsed)
    if ('error' in snapshot) {
        throw new Error(snapshot.error)
    }
    return snapshot.proposal
}

const run = (service: OwnerHistoryService, proposal: IrisProposal, isLive: () => boolean = () => true): Promise<IrisApplyOutcome> =>
    applyIrisProposal(proposal, isLive, { loadService: async () => service })

async function tick(p: IrisProposal): Promise<void> {
    const review = await import('../irisReview.svelte')
    review.createReview(p)
    review.markFullOpened(p, 'backgroundHTML')
    expect(review.setTicked(p, true)).toBe(true)
}

const doneIds = (service: OwnerHistoryService): string[] => service.view(A).done.map((step) => step.id)
const noteOf = (text: string, lang: string): string => notesLanguages(text)[lang]

beforeEach(() => {
    h.marks = 0
    h.listApplies = 0
    h.scriptApplies = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    DBState.db.characters = [fresh('A', { name: 'Alice' })] as unknown as typeof DBState.db.characters
    selIdState.selId = 0
    studioSwitch.enabled = true
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    studioSwitch.enabled = false
})

describe('a landed apply', () => {
    test('T1a with Studio never opened: two steps, bound to the character, and each Undo restores the exact old string', async () => {
        const { service } = build()
        const proposal = proposalFor({ description: 'new desc', creatorNotes: { text: 'new en' } })
        expect(studioScreen.open).toBe(false)
        const outcome = await run(service, proposal)
        expect(outcome).toMatchObject({ kind: 'applied', labels: proposal.changes.map((change) => change.label), studioReachable: true })
        expect(live().desc).toBe('new desc')
        expect(noteOf(live().creatorNotes as string, 'en')).toBe('new en')
        expect(noteOf(live().creatorNotes as string, 'ko')).toBe('ko body')
        expect(service.view(A).done.map((step) => step.label)).toEqual([
            { kind: 'field', field: 'desc' },
            { kind: 'field', field: 'creatorNotes' },
        ])
        expect(h.marks).toBeGreaterThan(0)
        expect(studioScreen.chaId).toBe('A')
        expect(service.undo(A).ok).toBe(true)
        expect(live().creatorNotes).toBe(NOTES)
        expect(service.undo(A).ok).toBe(true)
        expect(live().desc).toBe('d0')
    })

    test('a field card holding a change of another kind fails closed and writes nothing', async () => {
        const { service } = build()
        const proposal = proposalFor({ description: 'new desc' })
        const forged = { ...proposal, changes: [{ ...proposal.changes[0], kind: 'script' }] } as unknown as IrisProposal
        expect(await run(service, forged)).toEqual({ kind: 'failed' })
        expect(live().desc).toBe('d0')
        expect(doneIds(service)).toEqual([])
    })

    test('T5b a field change whose path is not the path of its own argument fails closed and writes nothing', async () => {
        const { service } = build()
        const proposal = proposalFor({ description: 'new desc' })
        // The forged path is a real field of the character and its `before` equals the live value, so only the path rule refuses it.
        const forged = {
            ...proposal,
            changes: [{ ...proposal.changes[0], path: 'systemPrompt', before: { had: true, value: 's0' } }],
        } as unknown as IrisProposal
        expect(await run(service, forged)).toEqual({ kind: 'failed' })
        expect(live().systemPrompt).toBe('s0')
        expect(live().desc).toBe('d0')
        expect(doneIds(service)).toEqual([])
        const unknownArg = { ...proposal, changes: [{ ...proposal.changes[0], arg: 'constructor' }] } as unknown as IrisProposal
        expect(await run(service, unknownArg)).toEqual({ kind: 'failed' })
        expect(live().desc).toBe('d0')
    })

    test('X1 a list proposal never reaches the script apply and a script proposal never reaches the list apply', async () => {
        const { service } = build()
        const shared = { key: 'dialogue:A', chaId: 'A', characterName: 'Alice', addedHosts: [], addedMore: 0 }
        const listProposal = { ...shared, id: 'iris-list-x1', list: 'alternateGreetings', changes: [], snapshot: [] } as unknown as IrisProposal
        const scriptProposal = { ...shared, id: 'iris-script-x1', script: { mode: 'lua', lowLevel: false }, changes: [] } as unknown as IrisProposal
        const before = { desc: live().desc, firstMessage: live().firstMessage }
        await run(service, listProposal)
        expect(h.listApplies).toBe(1)
        expect(h.scriptApplies).toBe(0)
        await run(service, scriptProposal)
        expect(h.listApplies).toBe(1)
        expect(h.scriptApplies).toBe(1)
        expect({ desc: live().desc, firstMessage: live().firstMessage }).toEqual(before)
        expect(doneIds(service)).toEqual([])
    })

    test('T1b a closed-Studio apply with visit id empty keeps the empty id, and one with a leftover id replaces the earlier point', async () => {
        const { service } = build()
        const first = await run(service, proposalFor({ description: 'one' }))
        expect(first.kind).toBe('applied')
        expect(service.view(A).restore?.visitId).toBe('')
        studioScreen.visitId = 'v-left'
        const second = await run(service, proposalFor({ description: 'two' }))
        expect(second.kind).toBe('applied')
        expect(service.view(A).restore?.visitId).toBe('v-left')
        expect(studioScreen.visitId).toBe('v-left')
    })

    test('T1c with Studio open on the character the binding is unchanged; with Studio last on another character and closed, the apply binds the open one', async () => {
        const { service } = build()
        studioScreen.open = true
        studioScreen.chaId = 'A'
        expect((await run(service, proposalFor({ description: 'open' }))).kind).toBe('applied')
        expect(studioScreen.chaId).toBe('A')

        studioScreen.open = false
        studioScreen.chaId = 'B'
        expect((await run(service, proposalFor({ description: 'closed' }))).kind).toBe('applied')
        expect(studioScreen.chaId).toBe('A')
        expect(live().desc).toBe('closed')
    })

    test('T1j a ko edit leaves the en section byte-equal and Undo restores the original string', async () => {
        const { service } = build()
        const outcome = await run(service, proposalFor({ creatorNotes: { language: 'ko', text: 'new ko' } }))
        expect(outcome.kind).toBe('applied')
        const stored = live().creatorNotes as string
        expect(noteOf(stored, 'ko')).toBe('new ko')
        expect(noteOf(stored, 'en')).toBe('EN body')
        expect(service.undo(A).ok).toBe(true)
        expect(live().creatorNotes).toBe(NOTES)
    })

    test('T1k with History in memory only the outcome carries the banner', async () => {
        const claim = createClaimDouble()
        claim.unsupported = true
        const { service } = build(claim)
        const outcome = await run(service, proposalFor({ description: 'mem' }))
        expect(service.view(A).phase).toBe('memoryOnly')
        expect(outcome.kind).toBe('applied')
        if (outcome.kind === 'applied') {
            expect(outcome.banner).not.toBeNull()
            expect(outcome.banner).toBe(historyBannerText(service.view(A).banner))
        }
        expect(live().desc).toBe('mem')
    })

    test('T1l with the Studio switch off the apply still lands and says Studio is not reachable; with it on, reachable', async () => {
        const { service } = build()
        studioSwitch.enabled = false
        const off = await run(service, proposalFor({ description: 'off' }))
        expect(off).toMatchObject({ kind: 'applied', studioReachable: false })
        expect(live().desc).toBe('off')
        expect(service.view(A).done).toHaveLength(1)
        studioSwitch.enabled = true
        const on = await run(service, proposalFor({ description: 'on' }))
        expect(on).toMatchObject({ kind: 'applied', studioReachable: true })
    })

    test('T1n no editField call carries a confirmed key', async () => {
        const { service } = build()
        const options: unknown[] = []
        const spy: OwnerHistoryService = { ...service, editField: (owner, path, value, option) => { options.push(option); return service.editField(owner, path, value, option) } }
        await run(spy, proposalFor({ description: 'x', greeting: 'y', creatorNotes: { text: 'z' } }))
        expect(options).toHaveLength(3)
        for (const option of options) {
            expect(option).toEqual({ coalesceKey: null, reportStep: true })
            expect(Object.hasOwn(option as object, 'confirmed')).toBe(false)
        }
    })
})

describe('a refused apply', () => {
    test('T1d a description that changed after the proposal is stale: it is named and nothing is written', async () => {
        const { service } = build()
        const proposal = proposalFor({ description: 'new', greeting: 'g' })
        live().desc = 'changed elsewhere'
        const outcome = await run(service, proposal)
        expect(outcome).toEqual({ kind: 'stale', labels: [proposal.changes[0].label] })
        expect(live().desc).toBe('changed elsewhere')
        expect(live().firstMessage).toBe('f0')
        expect(service.view(A).done).toHaveLength(0)
    })

    test('a creator notes section that changed after the proposal is stale, and so is a field that became absent', async () => {
        const { service } = build()
        const proposal = proposalFor({ creatorNotes: { text: 'new en' }, greeting: 'g' })
        live().creatorNotes = withLanguageBody(NOTES, 'en', 'someone edited')
        delete live().firstMessage
        const outcome = await run(service, proposal)
        expect(outcome.kind).toBe('stale')
        if (outcome.kind === 'stale') {
            expect(outcome.labels).toHaveLength(2)
        }
        expect(service.view(A).done).toHaveLength(0)
    })

    test('T1i another open character, and a duplicated id, are refused as the wrong character with both unchanged', async () => {
        const { service } = build()
        DBState.db.characters = [fresh('A', { name: 'Alice' }), fresh('B')] as unknown as typeof DBState.db.characters
        const proposal = proposalFor({ description: 'for A' })
        selIdState.selId = 1
        expect(await run(service, proposal)).toEqual({ kind: 'wrong-character' })
        expect(live(0).desc).toBe('d0')
        expect(live(1).desc).toBe('d0')

        DBState.db.characters = [fresh('A', { name: 'Alice' }), fresh('A', { name: 'Twin' })] as unknown as typeof DBState.db.characters
        selIdState.selId = 0
        const twin = proposalFor({ description: 'dup' })
        expect(await run(service, twin)).toEqual({ kind: 'wrong-character' })
        expect(live(0).desc).toBe('d0')
        expect(live(1).desc).toBe('d0')
        expect(service.view(A).done).toHaveLength(0)
    })

    test('T1r untagged text that appears beside the en section after the proposal is refused at apply: failed, note byte-equal, no step', async () => {
        const { service } = build()
        const proposal = proposalFor({ creatorNotes: { language: 'ko', text: 'new ko' } })
        const changed = 'Hello untagged' + NOTES
        live().creatorNotes = changed
        const outcome = await run(service, proposal)
        expect(outcome).toEqual({ kind: 'failed' })
        expect(live().creatorNotes).toBe(changed)
        expect(service.view(A).done).toHaveLength(0)
    })

    test('T1s a field that was absent when proposed and is an empty string at apply is stale, not applied', async () => {
        const { service } = build()
        delete live().firstMessage
        const proposal = proposalFor({ greeting: 'hello' })
        live().firstMessage = ''
        const outcome = await run(service, proposal)
        expect(outcome.kind).toBe('stale')
        expect(live().firstMessage).toBe('')
        expect(service.view(A).done).toHaveLength(0)
    })

    test('T1m a card that is no longer live is discarded and writes nothing', async () => {
        const { service } = build()
        const outcome = await run(service, proposalFor({ description: 'x' }), () => false)
        expect(outcome).toEqual({ kind: 'discarded' })
        expect(live().desc).toBe('d0')
        expect(service.view(A).done).toHaveLength(0)
        expect(studioScreen.chaId).toBe('')
    })

    test('E4-T1 a background embedding without the review tick is refused: failed, nothing written, no step', async () => {
        const { service } = build()
        const before = doneIds(service)
        const only = proposalFor({ backgroundEmbedding: '<div>new</div>' })
        expect(await run(service, only)).toEqual({ kind: 'failed' })
        expect(Object.hasOwn(live(), 'backgroundHTML')).toBe(false)
        expect(doneIds(service)).toEqual(before)

        DBState.db.characters = [fresh('A', { name: 'Alice', backgroundHTML: 'old' })] as unknown as typeof DBState.db.characters
        const mixed = proposalFor({ description: 'new', backgroundEmbedding: '<div>new</div>' })
        expect(await run(service, mixed)).toEqual({ kind: 'failed' })
        expect(live().backgroundHTML).toBe('old')
        expect(live().desc).toBe('d0')
        expect(doneIds(service)).toEqual(before)
    })

    test('E4-T2 a ticked background embedding applies once through Studio History, and the tick is consumed', async () => {
        const { service } = build()
        const before = doneIds(service)
        const p = proposalFor({ backgroundEmbedding: '<div>new</div>' })
        await tick(p)
        const outcome = await run(service, p)
        expect(outcome.kind).toBe('applied')
        expect(live().backgroundHTML).toBe('<div>new</div>')
        expect(doneIds(service)).toHaveLength(before.length + 1)
        expect(await run(service, p)).toEqual({ kind: 'failed' })
        expect(doneIds(service)).toHaveLength(before.length + 1)
    })

    test('E4-T5 a tick on one proposal object does not carry to an equal-content object', async () => {
        const { service } = build()
        const first = proposalFor({ backgroundEmbedding: '<div>new</div>' })
        const second = proposalFor({ backgroundEmbedding: '<div>new</div>' })
        await tick(first)
        expect(await run(service, second)).toEqual({ kind: 'failed' })
        expect(Object.hasOwn(live(), 'backgroundHTML')).toBe(false)
        expect((await run(service, first)).kind).toBe('applied')
    })

    test('T1o a service that fails to load gives failed', async () => {
        const outcome = await applyIrisProposal(proposalFor({ description: 'x' }), () => true, { loadService: async () => { throw new Error('no service') } })
        expect(outcome).toEqual({ kind: 'failed' })
        expect(live().desc).toBe('d0')
    })
})

describe('all or nothing', () => {
    test('T1e a second write refused midway undoes the first: failed, originals back and the same steps', async () => {
        const { service } = build()
        const before = doneIds(service)
        let calls = 0
        const refusing: OwnerHistoryService = {
            ...service,
            editField: (owner, path, value, options) => ++calls === 2 ? { ok: false, reason: 'precondition' } : service.editField(owner, path, value, options),
        }
        const outcome = await run(refusing, proposalFor({ description: 'new', greeting: 'g' }))
        expect(outcome).toEqual({ kind: 'failed' })
        expect(live().desc).toBe('d0')
        expect(live().firstMessage).toBe('f0')
        expect(doneIds(service)).toEqual(before)
    })

    test('T1f a second write that lands and then throws is undone with the first', async () => {
        const { service } = build()
        const before = doneIds(service)
        let calls = 0
        const throwing: OwnerHistoryService = {
            ...service,
            editField: (owner, path, value, options) => {
                const result = service.editField(owner, path, value, options)
                if (++calls === 2) {
                    throw new Error('notification failed after landing')
                }
                return result
            },
        }
        expect(await run(throwing, proposalFor({ description: 'new', greeting: 'g' }))).toEqual({ kind: 'failed' })
        expect(live().desc).toBe('d0')
        expect(live().firstMessage).toBe('f0')
        expect(doneIds(service)).toEqual(before)
    })

    test('T1p a landed second write and every undo that lands and then throws still end failed with the originals', async () => {
        const { service } = build()
        const before = doneIds(service)
        let calls = 0
        const throwing: OwnerHistoryService = {
            ...service,
            editField: (owner, path, value, options) => {
                const result = service.editField(owner, path, value, options)
                if (++calls === 2) {
                    throw new Error('late throw')
                }
                return result
            },
            undo: (owner) => {
                service.undo(owner)
                throw new Error('undo notification failed')
            },
        }
        expect(await run(throwing, proposalFor({ description: 'new', greeting: 'g' }))).toEqual({ kind: 'failed' })
        expect(live().desc).toBe('d0')
        expect(live().firstMessage).toBe('f0')
        expect(doneIds(service)).toEqual(before)
    })

    test('T1q an absent background embedding that landed and is then refused is absent again after the rollback', async () => {
        const { service } = build()
        const before = doneIds(service)
        const proposal = proposalFor({ description: 'new', backgroundEmbedding: '<b>bg</b>' })
        await tick(proposal)
        let calls = 0
        let presentAfterWrite: boolean | null = null
        let lengthAfterWrite = -1
        const refusing: OwnerHistoryService = {
            ...service,
            editField: (owner, path, value, options) => {
                const result = service.editField(owner, path, value, options)
                if (++calls === 2) {
                    presentAfterWrite = Object.hasOwn(live(), 'backgroundHTML')
                    lengthAfterWrite = service.view(owner).done.length
                    return { ok: false, reason: 'precondition' }
                }
                return result
            },
        }
        expect(Object.hasOwn(live(), 'backgroundHTML')).toBe(false)
        expect(await run(refusing, proposal)).toEqual({ kind: 'failed' })
        expect(presentAfterWrite).toBe(true)
        expect(lengthAfterWrite).toBe(before.length + 2)
        expect('backgroundHTML' in live()).toBe(false)
        expect(live().desc).toBe('d0')
        expect(doneIds(service)).toEqual(before)
    })

    test('T1g a foreign step on top stops the rollback: partial, and the foreign step is kept', async () => {
        const { service } = build()
        let calls = 0
        const intruded: OwnerHistoryService = {
            ...service,
            editField: (owner, path, value, options) => {
                calls++
                if (calls === 2) {
                    return { ok: false, reason: 'precondition' }
                }
                const result = service.editField(owner, path, value, options)
                service.editField(owner, 'systemPrompt', 'foreign', { coalesceKey: null })
                return result
            },
        }
        const proposal = proposalFor({ description: 'new', greeting: 'g' })
        const outcome = await run(intruded, proposal)
        expect(outcome).toEqual({ kind: 'partial', labels: [proposal.changes[0].label], studioReachable: true })
        expect(live().systemPrompt).toBe('foreign')
        expect(live().desc).toBe('new')
        expect(live().firstMessage).toBe('f0')
    })

    test('T1h an undo that is refused leaves the first field in place: partial', async () => {
        const { service } = build()
        let calls = 0
        const stuck: OwnerHistoryService = {
            ...service,
            editField: (owner, path, value, options) => ++calls === 2 ? { ok: false, reason: 'precondition' } : service.editField(owner, path, value, options),
            undo: () => ({ ok: false, reason: 'precondition' }),
        }
        const proposal = proposalFor({ description: 'new', greeting: 'g' })
        expect(await run(stuck, proposal)).toEqual({ kind: 'partial', labels: [proposal.changes[0].label], studioReachable: true })
        expect(live().desc).toBe('new')
    })

    test('T1h an undo that answers ok without effect is still reported from the live values', async () => {
        const { service } = build()
        let calls = 0
        const hollow: OwnerHistoryService = {
            ...service,
            editField: (owner, path, value, options) => ++calls === 2 ? { ok: false, reason: 'precondition' } : service.editField(owner, path, value, options),
            undo: () => ({ ok: true }) as StudioResult,
        }
        const proposal = proposalFor({ description: 'new', greeting: 'g' })
        expect((await run(hollow, proposal)).kind).toBe('partial')
        expect(live().desc).toBe('new')
    })
})
