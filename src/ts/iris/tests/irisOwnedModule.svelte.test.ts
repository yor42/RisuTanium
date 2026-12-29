// @vitest-environment jsdom
/**
 * The module card, from the propose tool to the write: the four-field allow-list (never `lowLevelAccess`, a namespace or an
 * `mcp` row), the character a card is made through, the open-to-apply predicate over the selected slot, the background
 * embedding review, the write grant that leaves the Studio open-module id alone, the store2 stub case and the list cards. Items
 * are stored by the run's own sink from the real tool; module rows are built like the real producers (stored bodies, and stubs
 * minted from their index entries); the write goes through the real owner history service and setters.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => {
    const known: Record<string, unknown> = { getSaveMarkCount: () => h.marks, requestSaveNow: () => {} }
    return new Proxy(known, { get: (target, key) => (typeof key === 'string' && key !== 'then' ? (target[key] ?? (() => undefined)) : undefined), has: () => true })
})
vi.mock('src/ts/storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    withCurrentTree: async (judge: () => unknown) => {
        judge()
        return { current: true }
    },
}))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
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
import { moduleEntryFields, storedModule } from 'src/ts/storage/store2/codec/modules'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import type { ListRef, Ref } from 'src/ts/storage/store2/format/types'
import { encodeRisuSaveLegacy, decodeRisuSave } from 'src/ts/storage/risuSave'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { roundTrip } from 'src/ts/storage/tests/store2/codecFixtures'
import { getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { irisCardsMember, readIrisCardShapes, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { newToolLoop, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { registerIrisTarget } from '../irisTarget'
import { grantOnce, registerAppDataRun } from 'src/ts/process/mcp/appdata/appDataRun'
import { moduleScopeDetail } from 'src/ts/process/mcp/appdata/appDataModules'
import { createOwnerHistoryService, type OwnerHistoryService } from 'src/ts/studio/history/ownerHistory.svelte'
import { moduleOwnerKey } from 'src/ts/studio/history/ownerPhase'
import { createFakeClock } from 'src/ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from 'src/ts/studio/history/tests/studioStoreDoubles'
import { moduleWriteTargetId, openStudioModuleId, resetOpenModuleIdForTests, withdrawnOpenModuleId, withModuleWriteGrant } from 'src/ts/studio/assets/openModuleForm.svelte'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { applyHybridCard, type HybridCardDeps } from '../irisCardApply'
import { createIrisCardSink } from '../irisCardSink'
import { abortAllUtilityRuns } from 'src/ts/process/utility/utilityRuns.svelte'
import { evictIrisCards, readIrisCard } from '../irisCardLive'
import { applyOwnedCard } from '../irisOwnedApply'
import { IRIS_MODULE_FIELDS, type IrisOwnedProposal } from '../irisOwnedKind'
import { callOwnedTool } from '../irisOwnedTools'
import { draftModuleCard, moduleOpenState, moduleRefused, parseModuleFieldArgs } from '../irisModuleProposal'
import { registerModuleLoader, unregisterModuleLoader, acquireModule } from 'src/ts/storage/store2/moduleAcquire'
import { moduleHeld, resetModuleHoldsForTest } from 'src/ts/storage/store2/moduleHolds'
import { suppressInterceptorsFor } from 'src/ts/process/request/interceptorSuppression'
import { AppDataClient } from 'src/ts/process/mcp/appdata/appDataClient'
import { NOT_LOADED, FAILED } from 'src/ts/process/mcp/appdata/appDataRun'
import { createReview, markFullOpened, needsReview, reviewReady, setTicked } from '../irisReview.svelte'
import { IRIS_CARD_COLLAPSE_OVER } from '../irisCardClip'

type Row = Record<string, unknown>
const MODULE = 'iris-propose-module-edit'
const LORE = 'iris-propose-module-lorebook-edit'
const REGEX = 'iris-propose-module-regex-edit'

const db = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const modules = (): Row[] => db().modules as Row[]

/** A module row as the store2 codec keeps it: the stored body. */
const body = (id: string, extra: Row = {}): Row => storedModule({ id, name: `Mod ${id}`, description: 'd0', ...extra } as JsonObject)
const UNIT: Ref = ['u1', 10, 0]
const ASSETS: ListRef = ['a1', 0, 0, 1]
/** The stub the loader keeps in the slot of a module that is not resident, minted from its index entry. */
const stubOf = (resident: Row): Row => moduleStubOf({ ...moduleEntryFields(resident as JsonObject), unit: UNIT, al: ASSETS, il: null })

const character = (chaId: string, extra: Row = {}): Row => ({
    type: 'character', chaId, name: `Char ${chaId}`, desc: '', firstMessage: '', chats: [], chatPage: 0, globalLore: [], customscript: [], alternateGreetings: [], modules: [], ...extra,
})

function setDb(extra: Row = {}): void {
    DBState.db = {
        characters: [character('A', { modules: ['M1'] }), character('B')], modules: [body('M1'), body('M2')], enabledModules: [], temperature: 80, botPresets: [], botPresetsId: 0,
        personas: [], selectedPersona: 0, username: '', personaPrompt: '', userNote: '', userIcon: '', utilityConversations: [], ...extra,
    } as unknown as typeof DBState.db
    selIdState.selId = 0
}

/** A run whose target is the character `chaId`, as a Hybrid run registers it. */
function runFor(chaId: string): ToolLoopState {
    const loop = newToolLoop(new AbortController().signal)
    registerAppDataRun(loop, { target: Object.freeze({ kind: 'character-id' as const, chaId }) })
    return loop
}

/** What the run stores for a propose call, through the real tool and the run's own sink. */
async function propose(args: Record<string, unknown>, tool = MODULE, loop = runFor('A')): Promise<{ text: string, items: IrisCardDraft[] }> {
    const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
    const out = await callOwnedTool(tool, args, { sink: sink.sink, loop })
    return { text: out.map((part) => (part.type === 'text' ? part.text : '')).join(''), items: sink.items() }
}

async function draftOf(args: Record<string, unknown>, tool = MODULE, loop = runFor('A')): Promise<IrisCardDraft> {
    const { text, items } = await propose(args, tool, loop)
    if (items.length !== 1) throw new Error(`not stored: ${text}`)
    return items[0]
}

function seed(...drafts: IrisCardDraft[]): void {
    const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: irisCardsMember(drafts) })]
    const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
}

function build(): OwnerHistoryService {
    return createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => '',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
        openModuleId: moduleWriteTargetId,
    })
}

let service: OwnerHistoryService
const deps = (extra: Partial<HybridCardDeps> = {}): HybridCardDeps => ({ requestSave: () => {}, now: () => 4242, loadService: async () => service, ...extra })

async function proposalOf(args: Record<string, unknown>, loop = runFor('A')): Promise<IrisOwnedProposal> {
    seed(await draftOf(args, MODULE, loop))
    const read = await readIrisCard('c1', 'a1', 1)
    if (read.kind !== 'live-owned') throw new Error(`read ${read.kind}`)
    return read.proposal
}

beforeEach(() => {
    h.marks = 0
    resetConversationWriter()
    resetOpenModuleIdForTests()
    resetStudioScreenForTests()
    setDb()
    service = build()
    evictIrisCards('c1')
})

afterEach(() => {
    abortAllUtilityRuns()
    evictIrisCards('c1')
    resetOpenModuleIdForTests()
    resetStudioScreenForTests()
})

describe('M-T1 the write list', () => {
    test('the literal table holds the four fields and nothing that decides access or references', () => {
        expect(Object.keys(IRIS_MODULE_FIELDS)).toEqual(['name', 'description', 'backgroundEmbedding', 'customModuleToggle'])
        expect(Object.values(IRIS_MODULE_FIELDS).sort()).toEqual(['backgroundEmbedding', 'customModuleToggle', 'moduleDescription', 'moduleName'])
    })

    test('lowLevelAccess, a namespace, hideIcon, mcp, an id and any other key are refused at parse and at propose', async () => {
        for (const key of ['lowLevelAccess', 'namespace', 'hideIcon', 'mcp', 'id', 'lorebook', 'regex', 'trigger']) {
            expect(parseModuleFieldArgs({ name: 'x', [key]: true }).ok, key).toBe(false)
            const made = await propose({ module: 'M1', name: 'x', [key]: true })
            expect(made.items, key).toEqual([])
        }
        expect(parseModuleFieldArgs({}).ok).toBe(false)
        expect(parseModuleFieldArgs({ name: 'two\nlines' }).ok).toBe(false)
        expect(parseModuleFieldArgs({ name: '  ' }).ok).toBe(false)
        expect(parseModuleFieldArgs({ description: 'ok', customModuleToggle: 't=T' }).ok).toBe(true)
    })

    test('stored arguments naming lowLevelAccess read unusable', async () => {
        const draft = await draftOf({ module: 'M1', name: 'New' })
        seed({ ...draft, args: { lowLevelAccess: true } })
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'unusable' })
    })

    test('a frozen proposal that names lowLevelAccess or mcp writes nothing and decides nothing', async () => {
        const real = await proposalOf({ module: 'M1', name: 'New' })
        for (const path of ['lowLevelAccess', 'mcp', 'namespace']) {
            const forged = { ...real, changes: [{ kind: 'field', arg: 'name', path, before: { had: true, value: false }, after: true }] } as unknown as IrisOwnedProposal
            expect(moduleRefused(forged), path).toBe(true)
            const decisions: string[] = []
            expect(await applyOwnedCard(forged, { isLive: () => true, decide: (decision) => { decisions.push(decision); return true }, loadService: async () => service }), path).toEqual({ kind: 'ignored' })
            expect(decisions).toEqual([])
        }
        expect(modules()[0].lowLevelAccess).toBeUndefined()
        expect(modules()[0].mcp).toBeUndefined()
    })
})

describe('M-T2 the character a card is made through and the open predicate', () => {
    test('the card keeps the run target character and an applied card writes the module row only', async () => {
        const draft = await draftOf({ module: 'M1', name: 'Renamed', description: 'd1' })
        expect(draft.target).toEqual({ k: 'module', id: 'M1', cha: 'A' })
        seed(draft)
        const result = await applyHybridCard('c1', 'a1', 1, deps())
        expect(result).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(modules()[0]).toMatchObject({ name: 'Renamed', description: 'd1' })
        expect(modules()[1]).toMatchObject({ name: 'Mod M2', description: 'd0' })
        expect(modules()[0].lowLevelAccess).toBeUndefined()
        expect(modules()[0].mcp).toBeUndefined()
        expect(moduleWriteTargetId()).toBeNull()
        expect(openStudioModuleId()).toBeNull()
        expect(withdrawnOpenModuleId()).toBeNull()
    })

    test('a module no target character attaches is out of scope at propose', async () => {
        const made = await propose({ module: 'M2', name: 'x' })
        expect(made.items).toEqual([])
        expect(made.text).toContain('Error')
    })

    test('the last non-private target wins, a private one only when no other holds the module', async () => {
        const two = (): ToolLoopState => {
            const loop = runFor('A')
            registerIrisTarget(loop, Object.freeze({ kind: 'character-id' as const, chaId: 'B' }))
            // An opened target counts only while a permission admits it.
            grantOnce(loop, 'B')
            return loop
        }
        const holders = async (loop: ToolLoopState, granted: string[]) =>
            (await moduleScopeDetail(loop, DBState.db.characters ?? [], modules(), { db: DBState.db, privateGranted: new Set(granted) })).holders
        setDb({ characters: [character('A', { modules: ['M1'] }), character('B', { modules: ['M1'] })] })
        expect((await holders(two(), [])).get('M1')).toBe('B')
        setDb({ characters: [character('A', { modules: ['M1'] }), character('B', { modules: ['M1'], license: 'private' })] })
        expect((await holders(two(), ['B'])).get('M1')).toBe('A')
        setDb({ characters: [character('A', { modules: ['M1'], license: 'private' }), character('B')] })
        expect((await holders(two(), ['A'])).get('M1')).toBe('A')
    })

    test('the card stays pending, open to apply, while the selected character does not attach the module', async () => {
        seed(await draftOf({ module: 'M1', name: 'Renamed' }))
        selIdState.selId = 1
        const read = await readIrisCard('c1', 'a1', 1)
        expect(read).toMatchObject({ kind: 'live-owned', openable: false })
        const result = await applyHybridCard('c1', 'a1', 1, deps())
        expect(result).toEqual({ kind: 'not-open' })
        expect(modules()[0].name).toBe('Mod M1')
        selIdState.selId = 0
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
    })

    test('a private selected character that attaches the module is not open, and says so', async () => {
        seed(await draftOf({ module: 'M1', name: 'Renamed' }))
        ;(DBState.db.characters as unknown as Row[])[0].license = 'private'
        expect(moduleOpenState({ id: 'M1' })).toBe('private')
        const read = await readIrisCard('c1', 'a1', 1)
        expect(read).toMatchObject({ kind: 'live-owned', openable: false, privateOpen: true })
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'not-open' })
        expect(modules()[0].name).toBe('Mod M1')
    })

    test('a selected slot whose modules list is not an array, or a detached one, never attaches', () => {
        ;(DBState.db.characters as unknown as Row[])[0].modules = 'M1'
        expect(moduleOpenState({ id: 'M1' })).toBe('closed')
        ;(DBState.db.characters as unknown as Row[])[0].modules = [{ id: 'M1' }]
        expect(moduleOpenState({ id: 'M1' })).toBe('closed')
        selIdState.selId = 9
        expect(moduleOpenState({ id: 'M1' })).toBe('closed')
    })

    test('a module attached by namespace counts as attached', () => {
        ;(DBState.db.characters as unknown as Row[])[0].modules = ['ns:one']
        expect(moduleOpenState({ id: 'M1', namespace: 'ns:one' })).toBe('open')
        expect(moduleOpenState({ id: 'M1' })).toBe('closed')
    })
})

describe('M-T3 and M-T4 the background embedding review', () => {
    test('a background change needs the review, and Apply without the tick writes nothing and decides nothing', async () => {
        const proposal = await proposalOf({ module: 'M1', backgroundEmbedding: '<style>x{}</style>' })
        expect(needsReview(proposal)).toBe(true)
        const decisions: string[] = []
        const context = { isLive: () => true, decide: (decision: string) => { decisions.push(decision); return true }, loadService: async () => service }
        expect(await applyOwnedCard(proposal, context as never)).toEqual({ kind: 'ignored' })
        expect(decisions).toEqual([])
        expect(modules()[0].backgroundEmbedding).toBeUndefined()
    })

    test('a short text is unlocked at once; ticking applies it exactly once', async () => {
        const proposal = await proposalOf({ module: 'M1', backgroundEmbedding: '<b>hi</b>' })
        createReview(proposal)
        expect(setTicked(proposal, true)).toBe(true)
        expect(reviewReady(proposal)).toBe(true)
        seed(await draftOf({ module: 'M1', backgroundEmbedding: '<b>hi</b>' }))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error('read')
        createReview(read.proposal)
        setTicked(read.proposal, true)
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(modules()[0].backgroundEmbedding).toBe('<b>hi</b>')
    })

    test('a long text cannot be ticked until the full text was opened', async () => {
        const long = 'x'.repeat(IRIS_CARD_COLLAPSE_OVER * 3)
        const proposal = await proposalOf({ module: 'M1', backgroundEmbedding: long })
        createReview(proposal)
        expect(setTicked(proposal, true)).toBe(false)
        expect(reviewReady(proposal)).toBe(false)
        markFullOpened(proposal, 'backgroundEmbedding')
        expect(setTicked(proposal, true)).toBe(true)
        expect(reviewReady(proposal)).toBe(true)
    })

    test('the name and description do not need the review', async () => {
        expect(needsReview(await proposalOf({ module: 'M1', name: 'n', description: 'd' }))).toBe(false)
    })
})

describe('M-T6 and the propose scope', () => {
    test('a module of no target character is refused with the scope text', async () => {
        const made = await propose({ module: 'M2', description: 'x' })
        expect(made.items).toEqual([])
        expect(made.text).not.toContain('M2 ')
    })
})

describe('M-T7 a stale card', () => {
    test('a field changed by hand reads changed', async () => {
        seed(await draftOf({ module: 'M1', name: 'Renamed' }))
        modules()[0].name = 'By hand'
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'changed' })
    })

    test('a field changed while Apply waits for its loads settles the card stale and is left as it is', async () => {
        seed(await draftOf({ module: 'M1', name: 'Renamed' }))
        const result = await applyHybridCard('c1', 'a1', 1, deps({ loadService: async () => { modules()[0].name = 'By hand'; return service } }))
        expect(result).toMatchObject({ kind: 'decided', decision: 'stale' })
        expect(modules()[0].name).toBe('By hand')
    })
    test('a lorebook list card applies as one Studio step and Undo puts it back', async () => {
        seed(await draftOf({ module: 'M1', changes: [{ op: 'add', content: 'c', keys: ['k'], comment: 'E' }] }, LORE))
        const read = await readIrisCard('c1', 'a1', 1)
        expect(read).toMatchObject({ kind: 'live-owned', openable: true })
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect((modules()[0].lorebook as unknown[] | undefined)?.length).toBe(1)
        const owner = moduleOwnerKey('M1')
        const grant = withModuleWriteGrant('M1', () => { service.undo(owner) })
        expect(grant).toBe(true)
        expect((modules()[0].lorebook as unknown[] | undefined)?.length ?? 0).toBe(0)
    })
})

describe('M-T9 a store2 stub', () => {
    test('a module that is a stub reads not-resident and Apply answers not-open without deciding', async () => {
        seed(await draftOf({ module: 'M1', name: 'Renamed' }))
        const resident = modules()[0]
        modules()[0] = stubOf(resident)
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'not-resident' })
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'not-open' })
    })
})

describe('M-T9 the block itself', () => {
    test('a frozen proposal over a module that became a stub answers not-open and decides nothing', async () => {
        const proposal = await proposalOf({ module: 'M1', name: 'Renamed' })
        modules()[0] = stubOf(modules()[0])
        const decisions: string[] = []
        expect(await applyOwnedCard(proposal, { isLive: () => true, decide: (decision) => { decisions.push(decision); return true }, loadService: async () => service })).toEqual({ kind: 'not-open' })
        expect(decisions).toEqual([])
    })
})
describe('M-C1 the applied values in the upstream database block', () => {
    test('a module changed by an applied card is carried by the legacy block format a .bin holds', async () => {
        seed(await draftOf({ module: 'M1', name: 'Renamed', description: 'd1' }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        const decoded = await decodeRisuSave(encodeRisuSaveLegacy({ modules: JSON.parse(JSON.stringify(modules())), characters: [] }))
        expect((decoded as unknown as { modules: Row[] }).modules[0]).toMatchObject({ id: 'M1', name: 'Renamed', description: 'd1' })
    })
})

describe('the copy', () => {
    test('the module card lines exist', () => {
        expect(language.iris.moduleOpenToApply).not.toBe('')
        expect(language.iris.modulePrivateToApply).not.toBe('')
        expect(language.iris.moduleLoadToApply).not.toBe('')
        expect(REGEX).toBe('iris-propose-module-regex-edit')
    })
})

describe('G-T2 and G-T3 the stored target and the load guard', () => {
    test('a stored module card keeps its id and character, and a card with no character reads unknown', async () => {
        const draft = await draftOf({ module: 'M1', name: 'Renamed' })
        seed(draft)
        const shapes = readIrisCardShapes(getSavedConversation('c1')!.turns.find((turn) => turn.id === 'a1')!)
        expect(shapes.kind === 'items' && shapes.items[0].kind === 'pending' ? shapes.items[0].item.target : null).toEqual({ k: 'module', id: 'M1', cha: 'A' })
        seed({ ...draft, target: { k: 'module', id: 'M1', cha: '' } })
        const bad = readIrisCardShapes(getSavedConversation('c1')!.turns.find((turn) => turn.id === 'a1')!)
        expect(bad.kind === 'items' ? bad.items[0].kind : null).toBe('unknown')
    })

    test('the Iris client reaches the owned Apply and the Studio graph only by dynamic import', () => {
        const source = readFileSync(resolve(process.cwd(), 'src/ts/process/mcp/irisclient.ts'), 'utf8')
        expect(source).not.toMatch(/^import[^\n]*(irisOwnedApply|irisModuleProposal|irisPresetProposal|studioHistoryService|ownerHistory|studioSetters|ownerTargets)/m)
        const tools = readFileSync(resolve(process.cwd(), 'src/ts/iris/irisOwnedTools.ts'), 'utf8')
        expect(tools).not.toMatch(/^import[^\n]*(irisOwnedApply|irisModuleProposal|irisPresetProposal|studioHistoryService|ownerHistory|studioSetters|ownerTargets)/m)
    })
})

describe('T11 an unattended module card through a character that is not open', () => {
    /** Loads the stub in slot 0 the way the page's loader does: the body is installed into the slot. */
    const loaderFor = (resident: Row) => registerModuleLoader(async () => {
        modules()[0] = resident
        return modules()[0] as unknown as Awaited<ReturnType<Parameters<typeof registerModuleLoader>[0]>>
    })
    const unattendedDeps = () => deps({ unattended: { check: () => null } })

    afterEach(() => {
        unregisterModuleLoader()
        resetModuleHoldsForTest()
    })

    const read = async (unattended: boolean) => {
        const loop = runFor('A')
        suppressInterceptorsFor(loop.signal)
        if (unattended) {
            loop.unattended = {} as NonNullable<ToolLoopState['unattended']>
        }
        const out = await new AppDataClient().callTool('app_read', { kind: 'module', id: 'M1', part: 'info' }, { toolLoop: loop })
        return out.map((part) => (part.type === 'text' ? part.text : '')).join('')
    }

    test('an unattended module read loads a stub for the call and lets it go; an attended one does not load it', async () => {
        const resident = modules()[0]
        modules()[0] = stubOf(resident)
        loaderFor(resident)
        expect(await read(false)).toBe(NOT_LOADED)
        expect(await read(true)).toContain('d0')
        expect(moduleHeld('M1')).toBe(false)
    })

    test('a read that throws after the load still lets the module go', async () => {
        const resident = modules()[0]
        modules()[0] = stubOf(resident)
        const broken = { ...resident }
        Object.defineProperty(broken, 'description', { enumerable: true, get: () => { throw new Error('broken') } })
        loaderFor(broken)
        expect(await read(true)).toBe(FAILED)
        expect(moduleHeld('M1')).toBe(false)
    })

    test('the draft of a stub lets the module go, also when the draft is refused', async () => {
        const resident = modules()[0]
        modules()[0] = stubOf(resident)
        const loop = runFor('A')
        loop.unattended = {} as NonNullable<ToolLoopState['unattended']>
        loaderFor(resident)
        expect((await draftModuleCard(MODULE, { module: 'M1', name: 'Renamed' }, loop)).ok).toBe(true)
        expect(moduleHeld('M1')).toBe(false)
        modules()[0] = stubOf(resident)
        expect((await draftModuleCard(MODULE, { module: 'M1' }, loop)).ok).toBe(false)
        expect(moduleHeld('M1')).toBe(false)
    })

    test('the character the card is made through is judged, not the selected one', async () => {
        seed(await draftOf({ module: 'M1', name: 'Renamed' }))
        selIdState.selId = 1
        expect(moduleOpenState({ id: 'M1' })).toBe('closed')
        expect(moduleOpenState({ id: 'M1' }, 'A')).toBe('open')
        expect(await applyHybridCard('c1', 'a1', 1, unattendedDeps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(modules()[0].name).toBe('Renamed')
        expect(selIdState.selId).toBe(1)
    })

    test('a history that would not survive a restart leaves the module card and writes nothing', async () => {
        seed(await draftOf({ module: 'M1', name: 'Renamed' }))
        const forgetful = new Proxy(service, {
            get: (target, key) => {
                if (key === 'view') {
                    return (owner: never) => ({ ...target.view(owner), persisted: false })
                }
                const value: unknown = Reflect.get(target, key)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
        expect(await applyHybridCard('c1', 'a1', 1, deps({ unattended: { check: () => null }, loadService: async () => forgetful }))).toEqual({ kind: 'left', reason: 'failed' })
        expect(modules()[0].name).toBe('Mod M1')
        expect((await readIrisCard('c1', 'a1', 1)).kind).toBe('live-owned')
    })

    test('T26 a page without Web Locks applies the module card, and Undo gives the old value', async () => {
        const claim = createClaimDouble()
        claim.unsupported = true
        service = createOwnerHistoryService({
            store: createMemoryStudioStore({ pageSession: 'p1' }), claim, clock: createFakeClock(1000), pageSession: 'p1',
            getVisitId: () => '', getMarkCount: () => h.marks, registerLeaveFlush: () => () => {}, openModuleId: moduleWriteTargetId,
        })
        seed(await draftOf({ module: 'M1', name: 'Renamed' }))

        expect(await applyHybridCard('c1', 'a1', 1, unattendedDeps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(modules()[0].name).toBe('Renamed')
        expect(service.view(moduleOwnerKey('M1')).banner).toBe('noLocks')
        expect(withModuleWriteGrant('M1', () => { expect(service.undo(moduleOwnerKey('M1')).ok).toBe(true) })).toBe(true)
        expect(modules()[0].name).toBe('Mod M1')
    })

    test('a module that is a store2 stub is loaded by the caller and then applied', async () => {
        seed(await draftOf({ module: 'M1', name: 'Renamed' }))
        const resident = modules()[0]
        modules()[0] = stubOf(resident)
        loaderFor(resident)
        selIdState.selId = 1
        const held = await acquireModule('M1')
        expect(await applyHybridCard('c1', 'a1', 1, unattendedDeps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        held?.release()
        expect(modules()[0].name).toBe('Renamed')
    })

    test('an unattended draft loads a stub module for the length of the call, and refuses one that cannot be loaded', async () => {
        const resident = modules()[0]
        modules()[0] = stubOf(resident)
        const loop = runFor('A')
        loop.unattended = {} as NonNullable<ToolLoopState['unattended']>
        loaderFor(resident)
        expect(await draftModuleCard(MODULE, { module: 'M1', name: 'Renamed' }, loop)).toMatchObject({ ok: true, target: { k: 'module', id: 'M1', cha: 'A' } })
        modules()[0] = stubOf(resident)
        registerModuleLoader(async () => { throw new Error('unreadable') })
        expect(await draftModuleCard(MODULE, { module: 'M1', name: 'Renamed' }, loop)).toMatchObject({ ok: false })
    })
})
