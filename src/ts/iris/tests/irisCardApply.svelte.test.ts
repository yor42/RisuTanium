// @vitest-environment jsdom
/**
 * The taps on stored suggestion cards over the real owner history service, the real setters, the real live reader, the
 * real conversation store and the real run registry. A proxy service passed as `deps.loadService` holds the applier's awaits
 * open so a run can start, or a peer can replace the item, between the tap and the first write.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks, requestSaveNow: () => {} }))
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
import { language } from 'src/lang'
import { changeLanguage, loadLocale } from 'src/lang'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import type { character } from 'src/ts/storage/database.svelte'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { studioSwitch } from 'src/ts/studio/studioSwitch.svelte'
import { startUtilityRun, abortAllUtilityRuns } from 'src/ts/process/utility/utilityRuns.svelte'
import { getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { IRIS_CARDS_KEY, irisCardsMember, readIrisCardShapes, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import { irisCardLabels, irisCardNotes } from 'src/ts/process/utility/conversations/irisCardNote'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import { applyHybridCard, autoApplyTurnCards, discardHybridCard, isApplyingHybridCard, type HybridCardDeps } from '../irisCardApply'
import { createIrisCardSink } from '../irisCardSink'
import { evictIrisCards, readIrisCard } from '../irisCardLive'
import { parseProposalArgs, snapshotProposal } from '../irisProposal'
import { parseScriptArgs, snapshotScriptProposal } from '../irisScriptProposal'
import { isListProposal } from '../irisListKind'
import { isScriptProposal } from '../irisScriptKind'
import type { IrisAnyProposal } from '../irisProposal'
import { createReview, markFullOpened, setTicked } from '../irisReview.svelte'

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const LUA_ROW = { comment: '', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: 'x = 1' }] }

const characters = (): Record<string, unknown>[] => DBState.db.characters as unknown as Record<string, unknown>[]
const live = (index = 0): Record<string, unknown> => characters()[index]

function fresh(chaId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '', alternateGreetings: [], chats: [], chatPage: 0,
        customscript: [], globalLore: [], triggerscript: [JSON.parse(JSON.stringify(LUA_ROW))], ...extra,
    }
}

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

function draftOf(tool: string, args: Record<string, unknown>, index = 0): IrisCardDraft {
    const owner = live(index) as unknown as character
    const who = { chaId: owner.chaId, name: owner.name }
    const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
    let proposal
    if (tool === 'iris-propose-script-edit') {
        const parsed = parseScriptArgs(args, who)
        if (parsed.ok === false) throw new Error(parsed.error)
        const snapshot = snapshotScriptProposal(owner, parsed.parsed)
        if (snapshot.ok === false) throw new Error(snapshot.error)
        proposal = snapshot.proposal
    } else {
        const parsed = parseProposalArgs(args, who)
        if ('error' in parsed) throw new Error(parsed.error)
        const snapshot = snapshotProposal(owner, parsed.parsed)
        if ('error' in snapshot) throw new Error(snapshot.error)
        proposal = snapshot.proposal
    }
    expect(sink.sink(proposal, { tool, args })).toBe(true)
    return sink.items()[0]
}

const field = (args: Record<string, unknown>, index = 0) => draftOf('iris-propose-character-edit', args, index)

function seedMembers(members: Array<Record<string, unknown>>): void {
    const turns = [codecTurn('u1', 'user', 'suggest')]
    members.forEach((member, index) => turns.push(codecTurn(`a${index + 1}`, 'assistant', 'proposed', { irisCards: member })))
    const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
}

const seed = (...drafts: IrisCardDraft[]) => seedMembers([irisCardsMember(drafts)])
const shapes = (turnId = 'a1') => {
    const read = readIrisCardShapes(getSavedConversation('c1')!.turns.find((turn) => turn.id === turnId)!)
    return read.kind === 'items' ? read.items : []
}
const stateOf = (n: number, turnId = 'a1') => shapes(turnId).find((item) => item.n === n)
const decidedOf = (n: number, turnId = 'a1') => {
    const found = stateOf(n, turnId)
    return found !== undefined && found.kind === 'decided' ? { state: found.item.state, outcome: found.item.outcome } : null
}
/** Records the review of proposal the way the card does: every change opened in full, then the box ticked. */
function tickReview(proposal: IrisAnyProposal): boolean {
    createReview(proposal)
    if (isScriptProposal(proposal)) {
        for (const change of proposal.changes) markFullOpened(proposal, change.id)
    }
    else if (!isListProposal(proposal)) {
        for (const change of proposal.changes) markFullOpened(proposal, change.path)
    }
    return setTicked(proposal, true)
}
const decidedItemOf = (n: number) => {
    const found = stateOf(n)
    if (found === undefined || found.kind !== 'decided') throw new Error(`item ${n} is not decided`)
    return found.item
}
const doneLabels = (service: OwnerHistoryService) => service.view(A).done.map((step) => step.label)

let service: OwnerHistoryService
/** A member of the real service with its methods bound to it, so a Proxy over the service changes only the member it names. */
function passThrough(target: OwnerHistoryService, key: string | symbol): unknown {
    const value: unknown = Reflect.get(target, key)
    return typeof value === 'function' ? value.bind(target) : value
}
const saves = { count: 0 }
const deps = (extra: Partial<HybridCardDeps> = {}): HybridCardDeps => ({ loadService: async () => service, requestSave: () => { saves.count += 1 }, now: () => 4242, ...extra })

beforeEach(() => {
    h.marks = 0
    saves.count = 0
    tracker.character.length = 0
    resetConversationWriter()
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    DBState.db.characters = [fresh('A', { name: 'Alice' })] as unknown as typeof DBState.db.characters
    selIdState.selId = 0
    studioSwitch.enabled = true
    service = build()
    evictIrisCards('c1')
})

afterEach(() => {
    abortAllUtilityRuns()
    evictIrisCards('c1')
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    studioSwitch.enabled = false
    changeLanguage('en')
})

describe('Apply', () => {
    test('T8 a resident character that is not selected answers not-open and stays pending; once selected, Apply succeeds', async () => {
        characters().push(fresh('B', { name: 'Bob' }))
        seed(field({ description: 'new desc' }))
        selIdState.selId = 1
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'not-open' })
        expect(stateOf(1)?.kind).toBe('pending')
        expect(live().desc).toBe('d0')
        selIdState.selId = 0
        const result = await applyHybridCard('c1', 'a1', 1, deps())
        expect(result).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(live().desc).toBe('new desc')
        expect(decidedOf(1)).toEqual({ state: 'applied', outcome: 'applied' })
        expect(doneLabels(service)).toEqual([{ kind: 'field', field: 'desc' }])
        expect(saves.count).toBe(1)
    })

    test('T9 a store2 stub answers not-open; once opened the same card applies without a reload', async () => {
        seed(field({ description: 'new desc' }))
        live().coldstorage = 'unit-1'
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'not-open' })
        expect(stateOf(1)?.kind).toBe('pending')
        delete live().coldstorage
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(live().desc).toBe('new desc')
    })

    test('T21 a target trashed after the proposal settles refused/unusable on Apply, and writes nothing', async () => {
        seed(field({ description: 'new desc' }))
        live().trashTime = 3
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'unusable' })
        expect(decidedOf(1)).toEqual({ state: 'refused', outcome: 'unusable' })
        expect(live().desc).toBe('d0')
    })

    test('T7 a live edit makes Apply refuse: the card stays pending and nothing is written', async () => {
        seed(field({ description: 'new desc' }))
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live')
        live().desc = 'edited by hand'
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(live().desc).toBe('edited by hand')
        expect(stateOf(1)?.kind).toBe('pending')
    })

    describe('a conversation whose record mode this build cannot run (read-only)', () => {
        const setMode = (mode: string): void => { (getSavedConversation('c1')!.record as unknown as Record<string, unknown>).mode = mode }
        const lifecycleDraft = (): IrisCardDraft => {
            const sink = createIrisCardSink({ limit: 9, storedPending: 0, toolLimits: { delete: 5, create: 5 }, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
            expect(sink.sink.storeLifecycle!({ tool: 'iris-propose-character-create', target: { k: 'new-character' }, args: { name: 'Mira' } })).toBe('stored')
            return sink.items()[0]
        }

        test('T16 Apply of a field card is refused at entry: the character is not edited and the card stays pending', async () => {
            seed(field({ description: 'new desc' }))
            setMode('future')
            expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
            expect(live().desc).toBe('d0')
            expect(stateOf(1)?.kind).toBe('pending')
            expect(saves.count).toBe(0)
        })

        test('T16b a record that turns read-only while the applier waits stops the write: the character is not edited', async () => {
            seed(field({ description: 'new desc' }))
            const result = await applyHybridCard('c1', 'a1', 1, deps({ loadService: async () => { setMode('future'); return service } }))
            expect(result).toEqual({ kind: 'ignored' })
            expect(live().desc).toBe('d0')
            expect(stateOf(1)?.kind).toBe('pending')
        })

        test('T17 Discard and Apply of a create card write nothing: no character, the item stays pending', async () => {
            seed(lifecycleDraft())
            setMode('future')
            expect(await discardHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
            expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
            expect(characters()).toHaveLength(1)
            expect(stateOf(1)?.kind).toBe('pending')
        })

        test('C: a runnable record still applies and discards', async () => {
            seed(field({ description: 'new desc' }))
            expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
            expect(live().desc).toBe('new desc')
        })
    })
    test('T13 Apply while a run of the conversation is live is refused; a double tap writes once', async () => {
        seed(field({ description: 'new desc' }))
        const run = startUtilityRun('c1')
        expect(run).not.toBeNull()
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(live().desc).toBe('d0')
        abortAllUtilityRuns()
        const first = applyHybridCard('c1', 'a1', 1, deps())
        expect(isApplyingHybridCard('c1', 'a1', 1)).toBe(true)
        const second = applyHybridCard('c1', 'a1', 1, deps())
        expect(await second).toEqual({ kind: 'ignored' })
        expect(await first).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(doneLabels(service)).toHaveLength(1)
        expect(isApplyingHybridCard('c1', 'a1', 1)).toBe(false)
    })

    test('T13b a run that starts while the applier waits on the history service stops the write; the item stays pending with its arguments and fingerprint', async () => {
        seed(field({ description: 'new desc' }))
        const before = JSON.parse(JSON.stringify(getSavedConversation('c1')!.turns[1][IRIS_CARDS_KEY]))
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        let entered: () => void = () => {}
        const reached = new Promise<void>((resolve) => { entered = resolve })
        const held = new Proxy(service, { get: (target, key, receiver) => key === 'whenReady' ? async (owner: Parameters<OwnerHistoryService['whenReady']>[0]) => { entered(); await gate; await target.whenReady(owner) } : passThrough(target, key) })
        const pending = applyHybridCard('c1', 'a1', 1, deps({ loadService: async () => held }))
        await reached
        expect(isApplyingHybridCard('c1', 'a1', 1)).toBe(true)
        expect(startUtilityRun('c1')).not.toBeNull()
        release()
        expect(await pending).toEqual({ kind: 'ignored' })
        expect(live().desc).toBe('d0')
        expect(JSON.parse(JSON.stringify(getSavedConversation('c1')!.turns[1][IRIS_CARDS_KEY]))).toEqual(before)
        expect(irisCardNotes({ conversationId: 'c1', priorIds: ['a1'], through: null }).byTurn.size).toBe(0)
        expect(isApplyingHybridCard('c1', 'a1', 1)).toBe(false)
    })

    test('T13c a peer that replaces the stored item during the same wait is not decided, and the character is not written', async () => {
        seed(field({ description: 'new desc' }))
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        let entered: () => void = () => {}
        const reached = new Promise<void>((resolve) => { entered = resolve })
        const held = new Proxy(service, { get: (target, key, receiver) => key === 'whenReady' ? async (owner: Parameters<OwnerHistoryService['whenReady']>[0]) => { entered(); await gate; await target.whenReady(owner) } : passThrough(target, key) })
        const pending = applyHybridCard('c1', 'a1', 1, deps({ loadService: async () => held }))
        await reached
        const other = field({ description: 'a different suggestion' })
        seedMembers([irisCardsMember([other])])
        const replaced = JSON.parse(JSON.stringify(getSavedConversation('c1')!.turns[1][IRIS_CARDS_KEY]))
        release()
        expect(await pending).toEqual({ kind: 'ignored' })
        expect(live().desc).toBe('d0')
        expect(JSON.parse(JSON.stringify(getSavedConversation('c1')!.turns[1][IRIS_CARDS_KEY]))).toEqual(replaced)
    })

    test('T13d Apply of a card whose target is gone is refused at entry while a run of the conversation is live: no decision is written', async () => {
        seed(field({ description: 'new desc' }))
        live().trashTime = 3
        expect(startUtilityRun('c1')).not.toBeNull()
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(stateOf(1)?.kind).toBe('pending')
        abortAllUtilityRuns()
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'unusable' })
    })

    test('T13e a second tap that would finish before the first is ignored at entry: the first tap writes the character once and decides it', async () => {
        seed(field({ description: 'new desc' }))
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        let entered: () => void = () => {}
        const reached = new Promise<void>((resolve) => { entered = resolve })
        const held = new Proxy(service, { get: (target, key) => key === 'whenReady' ? async (owner: Parameters<OwnerHistoryService['whenReady']>[0]) => { entered(); await gate; await target.whenReady(owner) } : passThrough(target, key) })
        const first = applyHybridCard('c1', 'a1', 1, deps({ loadService: async () => held }))
        await reached
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(live().desc).toBe('d0')
        expect(stateOf(1)?.kind).toBe('pending')
        release()
        expect(await first).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(live().desc).toBe('new desc')
        expect(doneLabels(service)).toHaveLength(1)
    })

    test('a wrong character at apply time writes nothing and answers not-open', async () => {
        seed(field({ description: 'new desc' }))
        const listed = characters()
        const trap = new Proxy(listed, { get: (target, key, receiver) => key === 'length' ? target.length : Reflect.get(target, key, receiver) })
        selIdState.selId = 0
        characters().push(fresh('B', { name: 'Bob' }))
        selIdState.selId = 1
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'not-open' })
        expect(trap).toBe(trap)
        expect(live().desc).toBe('d0')
    })

    test('a stale apply decides stale/stale', async () => {
        seed(field({ description: 'new desc' }))
        const proposal = await readIrisCard('c1', 'a1', 1)
        expect(proposal.kind).toBe('live')
        const guarded = new Proxy(service, {
            get: (target, key, receiver) => key === 'whenReady' ? async (owner: Parameters<OwnerHistoryService['whenReady']>[0]) => { await target.whenReady(owner); live().desc = 'moved under it' } : Reflect.get(target, key, receiver),
        })
        // The live reader runs before the applier's wait, so the edit lands between the read and the write: the applier's own check says stale.
        const result = await applyHybridCard('c1', 'a1', 1, deps({ loadService: async () => guarded }))
        expect(result).toMatchObject({ kind: 'decided', decision: 'stale' })
        expect(decidedOf(1)).toEqual({ state: 'stale', outcome: 'stale' })
        expect(live().desc).toBe('moved under it')
    })
})

describe('review gate and sibling cards', () => {
    test('T10 a script card applies only after the tick on the cached object; with none it is refused and stays pending; after a reload it is refused again', async () => {
        const script = draftOf('iris-propose-script-edit', { lua: 'y = 2' })
        seed(script)
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(stateOf(1)?.kind).toBe('pending')
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live') throw new Error(read.kind)
        expect(tickReview(read.proposal)).toBe(true)
        evictIrisCards('c1')
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(stateOf(1)?.kind).toBe('pending')
        const again = await readIrisCard('c1', 'a1', 1)
        if (again.kind !== 'live') throw new Error(again.kind)
        expect(tickReview(again.proposal)).toBe(true)
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect((live().triggerscript as Array<{ effect: Array<{ code: string }> }>)[0].effect[0].code).toBe('y = 2')
    })

    test('T19 applying one card on a turn keeps its sibling cards live with their ticks: a script card and a background card', async () => {
        const script = draftOf('iris-propose-script-edit', { lua: 'y = 2' })
        const background = field({ backgroundEmbedding: '<div>bg</div>' })
        const plain = field({ description: 'new desc' })
        seed(plain, script, background)
        const tick = async (n: number) => {
            const read = await readIrisCard('c1', 'a1', n)
            if (read.kind !== 'live') throw new Error(`${n}: ${read.kind}`)
            expect(tickReview(read.proposal)).toBe(true)
            return read.proposal
        }
        const scriptObject = await tick(2)
        const backgroundObject = await tick(3)
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        const afterScript = await readIrisCard('c1', 'a1', 2)
        const afterBackground = await readIrisCard('c1', 'a1', 3)
        expect(afterScript.kind === 'live' && afterScript.proposal === scriptObject).toBe(true)
        expect(afterBackground.kind === 'live' && afterBackground.proposal === backgroundObject).toBe(true)
        expect(await applyHybridCard('c1', 'a1', 2, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(await applyHybridCard('c1', 'a1', 3, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(live().backgroundHTML).toBe('<div>bg</div>')
        expect(decidedOf(2)).toEqual({ state: 'applied', outcome: 'applied' })
    })

    test('T16 an unknown-tool item beside the decided one is carried byte-equal through the outcome write', async () => {
        const unknown = { n: 2, state: 'pending', tool: 'iris-propose-future', target: { k: 'world', id: 'x' }, args: { deep: [1, { x: 2 }] }, fp: 'f', extra: [true] }
        const known = { n: 1, state: 'pending', ...field({ description: 'new desc' }) }
        seedMembers([{ v: 1, items: [known, unknown] }])
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided' })
        const items = (getSavedConversation('c1')!.turns[1][IRIS_CARDS_KEY] as { items: unknown[] }).items
        expect(items[1]).toEqual(unknown)
        expect(stateOf(2)?.kind).toBe('unknown')
    })
})

describe('Discard and the notes', () => {
    test('Discard decides discarded for a live card, stale for a changed one and unusable for an unusable one, and touches no character', async () => {
        seed(field({ description: 'one' }), field({ description: 'two' }), field({ description: 'three' }))
        // Item 2 changes under its card; item 3's target is trashed after item 2 is read.
        expect(await discardHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'discarded' })
        expect(decidedOf(1)).toEqual({ state: 'discarded', outcome: 'discarded' })
        live().desc = 'edited'
        expect(await discardHybridCard('c1', 'a1', 2, deps())).toMatchObject({ kind: 'decided', decision: 'stale' })
        expect(decidedOf(2)).toEqual({ state: 'stale', outcome: 'stale' })
        live().trashTime = 1
        expect(await discardHybridCard('c1', 'a1', 3, deps())).toMatchObject({ kind: 'decided', decision: 'unusable' })
        expect(decidedOf(3)).toEqual({ state: 'refused', outcome: 'unusable' })
        expect(live().desc).toBe('edited')
        expect(await discardHybridCard('c1', 'a1', 3, deps())).toEqual({ kind: 'ignored' })
    })

    test('a Discard that resumes while the same card Apply is in flight is ignored; the Apply then writes the character and decides it applied', async () => {
        seed(field({ description: 'new desc' }))
        let release: () => void = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        let entered: () => void = () => {}
        const reached = new Promise<void>((resolve) => { entered = resolve })
        const held = new Proxy(service, { get: (target, key) => key === 'whenReady' ? async (owner: Parameters<OwnerHistoryService['whenReady']>[0]) => { entered(); await gate; await target.whenReady(owner) } : passThrough(target, key) })
        const discarding = discardHybridCard('c1', 'a1', 1, deps())
        const applying = applyHybridCard('c1', 'a1', 1, deps({ loadService: async () => held }))
        await reached
        expect(await discarding).toEqual({ kind: 'ignored' })
        expect(stateOf(1)?.kind).toBe('pending')
        release()
        expect(await applying).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(live().desc).toBe('new desc')
        expect(decidedOf(1)).toEqual({ state: 'applied', outcome: 'applied' })
    })

    test('the outcome write replaces the list, the conversation, its turns and the decided turn instead of changing them in place', async () => {
        seed(field({ description: 'one' }), field({ description: 'two' }))
        const list = (DBState.db as unknown as { utilityConversations: Conversation[] }).utilityConversations
        const before = list[0]
        const turns = before.turns
        const turn = before.turns[1]
        const snapshotBefore = JSON.stringify(before)
        expect(await discardHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided' })
        const after = (DBState.db as unknown as { utilityConversations: Conversation[] }).utilityConversations
        expect(after).not.toBe(list)
        expect(after[0]).not.toBe(before)
        expect(before.turns).toBe(turns)
        expect(before.turns[1]).toBe(turn)
        expect(JSON.stringify(before)).toBe(snapshotBefore)
    })
    test('T14 the next request carries the decided card as a [Note] line, labels and outcome only', async () => {
        seed(field({ description: 'new desc' }), field({ name: 'Renamed' }))
        await applyHybridCard('c1', 'a1', 1, deps())
        await discardHybridCard('c1', 'a1', 2, deps())
        const notes = irisCardNotes({ conversationId: 'c1', priorIds: ['a1'], through: null })
        const lines = notes.byTurn.get('a1')!.split('\n')
        expect(lines).toHaveLength(2)
        expect(lines[0]).toBe(`[Note] Applied to Alice: ${irisCardLabels(decidedItemOf(1)).join(', ')}`)
        expect(lines[1]).toContain('[Note] Discarded the suggestion for Alice')
        expect(JSON.stringify(getSavedConversation('c1')!.turns[1])).not.toContain('new desc')
        const covered = irisCardNotes({ conversationId: 'c1', priorIds: ['a1'], through: 'a1' })
        expect(covered.byTurn.size).toBe(0)
        expect(covered.afterSummary.split('\n')).toHaveLength(2)
    })

    test('T15 a card made in English reads with Korean labels after a language switch', async () => {
        seed(field({ description: 'new desc' }))
        await discardHybridCard('c1', 'a1', 1, deps())
        const item = decidedItemOf(1)
        const english = irisCardLabels(item)
        expect(await loadLocale('ko')).toBe(true)
        changeLanguage('ko')
        const korean = irisCardLabels(item)
        expect(korean).not.toEqual(english)
        expect(language.iris.noteDiscarded).not.toBe('Discarded the suggestion for {name}: {fields}')
    })
})

describe('auto-approve everything applies the cards of a reply (MC-17073)', () => {
    test('every card is applied in turn, code included, with no tick', async () => {
        seed(field({ description: 'new desc' }), draftOf('iris-propose-script-edit', { lua: 'y = 2' }))
        await autoApplyTurnCards('c1', 'a1', async () => true, deps())
        expect(decidedOf(1)).toEqual({ state: 'applied', outcome: 'applied' })
        expect(decidedOf(2)).toEqual({ state: 'applied', outcome: 'applied' })
        expect(live().desc).toBe('new desc')
        expect((live().triggerscript as Array<{ effect: Array<{ code: string }> }>)[0].effect[0].code).toBe('y = 2')
    })

    test('a switch back to Ask after the first card leaves the rest as cards', async () => {
        seed(field({ description: 'new desc' }), draftOf('iris-propose-script-edit', { lua: 'y = 2' }))
        let asked = 0
        await autoApplyTurnCards('c1', 'a1', async () => ++asked === 1, deps())
        expect(stateOf(1)?.kind).toBe('decided')
        expect(stateOf(2)?.kind).toBe('pending')
    })

    test('a card whose character is not open stays a card', async () => {
        seed(field({ description: 'new desc' }))
        characters().push(fresh('B', { name: 'Bob' }))
        selIdState.selId = 1
        await autoApplyTurnCards('c1', 'a1', async () => true, deps())
        expect(stateOf(1)?.kind).toBe('pending')
        expect(live().desc).toBe('d0')
    })
})
