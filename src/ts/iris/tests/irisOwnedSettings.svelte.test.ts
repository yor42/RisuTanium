// @vitest-environment jsdom
/**
 * The settings card, from the propose tool to the write: the allow-list, the value rules, the module toggle rule at
 * its three sites (propose, read, the synchronous block before the first write), the generic refusal text, the outcome-first
 * commit order and the Low Level Access fact. Items are stored by the run's own sink from the real tool; module rows are built
 * like the real producers (stored bodies, and stubs minted from their index entries). The toggle rule against the real module
 * selection is in `irisModuleToggleOracle.test.ts`.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => {
    const known: Record<string, unknown> = { getSaveMarkCount: () => 0, requestSaveNow: () => {} }
    return new Proxy(known, { get: (target, key) => (typeof key === 'string' && key !== 'then' ? (target[key] ?? (() => undefined)) : undefined), has: () => true })
})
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

import { DBState } from 'src/ts/stores.svelte'
import { language } from 'src/lang'
import { getModelList, LLMFormat } from 'src/ts/model/modellist'
import { addedSourceOf } from 'src/ts/model/modelData/addedModels.svelte'
import { isPluginModel } from 'src/ts/model/pluginModel'
import { advertisedFor } from 'src/ts/process/utility/advertisedFor'
import { assembleDatabase, unitMapSource } from 'src/ts/storage/store2/codec'
import { moduleEntryFields, storedModule } from 'src/ts/storage/store2/codec/modules'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import type { ListRef, Ref } from 'src/ts/storage/store2/format/types'
import { encodeRisuSaveLegacy, decodeRisuSave } from 'src/ts/storage/risuSave'
import { assembled, conversation as codecConversation, dbWith, turn as codecTurn } from 'src/ts/storage/tests/store2/conversationFixtures'
import { asDatabase, buildSmall, roundTrip, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { getSavedConversation, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { irisCardsMember, readIrisCardShapes, type IrisCardDraft } from 'src/ts/process/utility/conversations/irisCards'
import { irisCardOutcomeText } from 'src/ts/process/utility/conversations/irisCardNote'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { applyHybridCard, discardHybridCard, type HybridCardDeps } from '../irisCardApply'
import { createIrisCardSink } from '../irisCardSink'
import { abortAllUtilityRuns, startUtilityRun } from 'src/ts/process/utility/utilityRuns.svelte'
import { evictIrisCards, readIrisCard } from '../irisCardLive'
import { applyOwnedCard, type OwnedApplyContext, type OwnedOps } from '../irisOwnedApply'
import { IRIS_SETTINGS_WRITE_KEYS, IRIS_THEME_OPTIONS, MODULE_TOGGLE_REFUSED, type IrisOwnedProposal } from '../irisOwnedKind'
import { callOwnedTool, SETTINGS_TOOL } from '../irisOwnedTools'
import { parseSettingsArgs, snapshotSettings } from '../irisSettingsProposal'

type Row = Record<string, unknown>
const MCP_URL = 'https://mcp.invalid/a'
const SETTINGS = 'iris-propose-settings-edit'

const db = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const modules = (): Row[] => db().modules as Row[]

/** A module row as the store2 codec keeps it: the stored body. */
const body = (id: string, extra: Row = {}): Row => storedModule({ id, name: `Mod ${id}`, description: '', ...extra } as JsonObject)
const UNIT: Ref = ['u1', 10, 0]
const ASSETS: ListRef = ['a1', 0, 0, 1]
/** The stub the loader keeps in the slot of a module that is not resident, minted from its index entry. */
const stubOf = (resident: Row): Row => moduleStubOf({ ...moduleEntryFields(resident as JsonObject), unit: UNIT, al: ASSETS, il: null })
const mcp = { url: MCP_URL }

function setDb(extra: Row = {}): void {
    DBState.db = {
        characters: [], modules: [body('A'), body('B')], enabledModules: [], temperature: 80, maxResponse: 300, theme: '', lineHeight: 1.25,
        personas: [], selectedPersona: 0, username: '', personaPrompt: '', userNote: '', userIcon: '', utilityConversations: [], ...extra,
    } as unknown as typeof DBState.db
}

/** What the run stores for a propose call, through the real tool and the run's own sink. */
async function propose(args: Record<string, unknown>, tool = SETTINGS): Promise<{ text: string, items: IrisCardDraft[] }> {
    const sink = createIrisCardSink({ limit: 9, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true })
    const out = await callOwnedTool(tool, args, { sink: sink.sink })
    return { text: out.map((part) => (part.type === 'text' ? part.text : '')).join(''), items: sink.items() }
}

async function draftOf(args: Record<string, unknown>): Promise<IrisCardDraft> {
    const { text, items } = await propose(args)
    if (items.length !== 1) throw new Error(`not stored: ${text}`)
    return items[0]
}

function seed(...drafts: IrisCardDraft[]): void {
    const turns = [codecTurn('u1', 'user', 'suggest'), codecTurn('a1', 'assistant', 'proposed', { irisCards: irisCardsMember(drafts) })]
    const read = assembled(roundTrip(dbWith([codecConversation('c1', turns)])).first)
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = read as unknown as Conversation[]
}

function seedMode(mode: string, ...drafts: IrisCardDraft[]): void {
    ;(DBState.db as unknown as { utilityConversations: unknown }).utilityConversations = [{
        id: 'c1',
        record: { mode, workspaceId: null, preset: null, title: 'c1', createdAt: 1, updatedAt: 2 },
        turns: [{ id: 'u1', role: 'user', content: 'suggest', at: 1 }, { id: 'a1', role: 'assistant', content: 'proposed', at: 2, state: 'done', irisCards: irisCardsMember(drafts) }],
    }] as unknown as Conversation[]
}

const stateOf = (n = 1) => {
    const read = readIrisCardShapes(getSavedConversation('c1')!.turns.find((turn) => turn.id === 'a1')!)
    return read.kind === 'items' ? read.items.find((item) => item.n === n) : undefined
}
const decidedOf = (n = 1) => {
    const found = stateOf(n)
    return found !== undefined && found.kind === 'decided' ? { state: found.item.state, outcome: found.item.outcome, target: found.item.target } : null
}

/** The module list operation as the app has it (the real one is exercised in the oracle file), so a test sees the write it makes. */
const ops: OwnedOps = {
    setModuleGlobal: (id, on) => {
        const list = db().enabledModules as string[]
        const at = list.indexOf(id)
        if (on) {
            if (at === -1) list.push(id)
        } else if (at !== -1) {
            list.splice(at, 1)
        }
        db().enabledModules = list
    },
    editPersona: () => false,
    refreshLook: (paths) => { looks.push([...paths]) },
}
const looks: string[][] = []
const deps = (extra: Partial<HybridCardDeps> = {}): HybridCardDeps => ({ requestSave: () => {}, now: () => 4242, owned: { load: async () => ops }, ...extra })

/** A context that records what Apply decided. */
function context(over: Partial<OwnedApplyContext> = {}): OwnedApplyContext & { decisions: string[] } {
    const decisions: string[] = []
    return { decisions, isLive: () => true, decide: (decision) => { decisions.push(decision); return true }, load: async () => ops, ...over }
}

async function proposalOf(args: Record<string, unknown>): Promise<IrisOwnedProposal> {
    const parsed = parseSettingsArgs(args)
    if (parsed.ok === false) throw new Error(parsed.error)
    const snapshot = snapshotSettings(parsed.parsed)
    if (snapshot.ok === false) throw new Error(snapshot.error)
    return snapshot.proposal
}

beforeEach(() => {
    resetConversationWriter()
    setDb()
    evictIrisCards('c1')
})

afterEach(() => {
    abortAllUtilityRuns()
    evictIrisCards('c1')
})

describe('S-T1 the write list', () => {
    test('the literal list holds the plain settings and the enabled modules, and nothing else', () => {
        expect([...IRIS_SETTINGS_WRITE_KEYS]).toEqual([
            'temperature', 'maxResponse', 'theme', 'lineHeight',
            'zoomsize', 'iconsize', 'textAreaSize', 'textAreaTextSize', 'sideBarSize', 'assetWidth', 'animationSpeed', 'waifuWidth', 'waifuWidth2', 'font', 'textTheme', 'roundIcons', 'textBorder', 'textScreenRounded',
            'sendWithEnter', 'swipe', 'fixedChatTextarea', 'clickToEdit', 'autoScrollToNewMessage', 'alwaysScrollToNewMessage', 'newMessageButtonStyle', 'showMemoryLimit', 'showFirstMessagePages', 'hideAllImages', 'showFolderName', 'useChatCopy', 'playMessage',
            'maxContext', 'frequencyPenalty', 'PresensePenalty', 'top_p', 'top_k', 'min_p', 'top_a', 'repetition_penalty', 'reasoningEffort', 'verbosity', 'loreBookDepth', 'loreBookToken',
            'aiModel', 'subModel', 'enabledModules',
        ])
    })

    test('no key, address, plugin, permission, experimental switch, custom code or ask-first switch can be suggested', () => {
        for (const key of ['openAIKey', 'proxyKey', 'forceReplaceUrl', 'connections', 'plugins', 'pluginV2', 'currentPluginProvider', 'useExperimental', 'customCSS', 'guiHTML', 'customFont', 'customTextTheme', 'askRemoval', 'instantRemove', 'autoTranslate', 'requestRetrys', 'genTime', 'customModels', 'hypaCustomSettings', 'ltmSettings', 'utilityWorkspaces', '__proto__', 'constructor']) {
            const args = JSON.parse(`{"temperature": 90, "${key}": true}`) as Record<string, unknown>
            expect(parseSettingsArgs(args).ok, key).toBe(false)
        }
    })

    test('parse refuses language, openAIKey, plugins and moduleIntergration, and a value of the wrong type', () => {
        for (const key of ['maxContext', 'swipe', 'language', 'openAIKey', 'plugins', 'moduleIntergration', 'zoomsize']) {
            const parsed = parseSettingsArgs({ [key]: 'x' })
            expect(parsed.ok, key).toBe(false)
        }
        for (const args of [{ temperature: 90 }, { maxResponse: 500 }, { theme: 'waifu' }, { lineHeight: 1.5 }, { enableModules: ['A'] }, { disableModules: ['A'] }]) {
            expect(parseSettingsArgs(args).ok, JSON.stringify(args)).toBe(true)
        }
    })

    test('the value rules: integers in range, no disabled sentinel, a line height from 0.5 to 3, at most 20 module ids', () => {
        for (const args of [{ temperature: 201 }, { temperature: -1000 }, { temperature: 1.5 }, { temperature: '90' }, { maxResponse: 1.5 }, { maxResponse: -1 }, { lineHeight: 0.4 }, { lineHeight: 3.1 }, { lineHeight: Number.NaN },
            { enableModules: Array.from({ length: 21 }, (_, at) => `m${at}`) }, { enableModules: [''] }, { enableModules: 'A' }, {}]) {
            expect(parseSettingsArgs(args).ok, JSON.stringify(args)).toBe(false)
        }
        for (const args of [{ zoomsize: 49 }, { zoomsize: 201 }, { zoomsize: 100.5 }, { assetWidth: -2 }, { animationSpeed: 1.1 }, { font: 'custom' }, { textTheme: 'custom' }, { newMessageButtonStyle: 'x' }, { swipe: 1 }, { swipe: 'true' }, { maxContext: -1 },
            { top_p: -1000 }, { top_k: 1.5 }, { reasoningEffort: 5 }, { verbosity: 3 }, { loreBookDepth: -1 }]) {
            expect(parseSettingsArgs(args).ok, JSON.stringify(args)).toBe(false)
        }
        for (const args of [{ zoomsize: 120 }, { animationSpeed: 0 }, { font: 'timesnewroman' }, { swipe: false }, { maxContext: 32000 }, { top_p: 0.95 }, { reasoningEffort: -1 }, { loreBookToken: 0 },
            { temperature: 0 }, { temperature: 200 }, { maxResponse: 65536 }, { lineHeight: 0.5 }, { lineHeight: 3 }]) {
            expect(parseSettingsArgs(args).ok, JSON.stringify(args)).toBe(true)
        }
    })
})

describe('S-C2 no reference input is writable', () => {
    test('moduleIntergration and the persona module keys are refused whatever else is named', () => {
        for (const key of ['moduleIntergration', 'embeddedModule', 'risutaniumPersonaModules', 'modules']) {
            expect(parseSettingsArgs({ temperature: 90, [key]: 'x' }).ok, key).toBe(false)
        }
    })
})

describe('S-T2 a stored item cannot widen the list', () => {
    test('stored arguments naming a setting outside the list read unusable', async () => {
        seed({ tool: SETTINGS, target: { k: 'settings' }, args: { customCSS: 'x' }, fp: 'f' })
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'unusable' })
    })

    test('a frozen proposal with the path openAIKey writes nothing and decides nothing', async () => {
        const real = await proposalOf({ temperature: 90 })
        const forged = { ...real, changes: [{ kind: 'scalar', path: 'openAIKey', before: { had: false }, after: 'secret' }] } as unknown as IrisOwnedProposal
        const held = context()
        expect(await applyOwnedCard(forged, held)).toEqual({ kind: 'ignored' })
        expect(held.decisions).toEqual([])
        expect(db().openAIKey).toBeUndefined()
        expect(db().temperature).toBe(80)
    })
})

describe('S-T3 and S-T4 a stale card', () => {
    test('a value changed by hand reads changed, and Discard settles it stale with the settings target kept', async () => {
        seed(await draftOf({ temperature: 90 }))
        const first = await readIrisCard('c1', 'a1', 1)
        expect(first.kind).toBe('live-owned')
        const again = await readIrisCard('c1', 'a1', 1)
        expect(again.kind === 'live-owned' && first.kind === 'live-owned' && again.proposal === first.proposal).toBe(true)
        db().temperature = 70
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'changed' })
        expect(await discardHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'stale' })
        expect(decidedOf()).toEqual({ state: 'stale', outcome: 'stale', target: { k: 'settings' } })
        expect(db().temperature).toBe(70)
    })

    test('a value that changes while Apply waits for its loads settles the card stale and is left as it is', async () => {
        seed(await draftOf({ temperature: 90 }))
        const result = await applyHybridCard('c1', 'a1', 1, deps({ owned: { load: async () => { db().temperature = 55; return ops } } }))
        expect(result).toMatchObject({ kind: 'decided', decision: 'stale' })
        expect(decidedOf()).toMatchObject({ state: 'stale' })
        expect(db().temperature).toBe(55)
    })
})

describe('E6-T-LIVE a run that goes live while Apply waits for its loads', () => {
    test('the owned Apply is ignored, decides nothing and leaves the values as they are', async () => {
        seed(await draftOf({ temperature: 90 }))
        const result = await applyHybridCard('c1', 'a1', 1, deps({ owned: { load: async () => { expect(startUtilityRun('c1')).not.toBeNull(); return ops } } }))
        expect(result).toEqual({ kind: 'ignored' })
        expect(stateOf()?.kind).toBe('pending')
        expect(db().temperature).toBe(80)
    })
})

describe('S-T5 the theme', () => {
    test('custom is refused and the list is the one the Display settings offer', () => {
        expect(parseSettingsArgs({ theme: 'custom' }).ok).toBe(false)
        expect(parseSettingsArgs({ theme: 'waifu' }).ok).toBe(true)
        const source = readFileSync(resolve(process.cwd(), 'src/lib/SettingsShell/display/ThemeCards.svelte'), 'utf8')
        const offered = [...source.matchAll(/\{ value: '([^']*)', key: '[^']*' \}/g)].map((match) => match[1])
        expect([...IRIS_THEME_OPTIONS]).toEqual(offered)
    })

    test('the tool names every non-empty theme in its description, advertises no enum, and the parse still refuses others', () => {
        const theme = (SETTINGS_TOOL.inputSchema.properties as Record<string, Record<string, unknown>>).theme
        expect(theme.enum).toBeUndefined()
        for (const option of IRIS_THEME_OPTIONS.filter((value) => value !== '')) {
            expect(theme.description).toContain(`"${option}"`)
        }
        expect(parseSettingsArgs({ theme: '' }).ok).toBe(true)
        expect(parseSettingsArgs({ theme: 'other' }).ok).toBe(false)
    })
})

describe('S-T12 the model', () => {
    const listed = () => getModelList<false>().filter((model) => !isPluginModel(model.id) && addedSourceOf(model.id) === undefined)

    test('a listed model and an own custom model are accepted; an unknown id, a plugin model and an empty one are not', () => {
        setDb({ customModels: [{ id: 'xcustom:::mine', name: 'My server model', format: LLMFormat.OpenAICompatible }, { id: 'xcustom:::plug', name: 'Plug', format: LLMFormat.Plugin }] })
        expect(parseSettingsArgs({ aiModel: listed()[0].id }).ok).toBe(true)
        expect(parseSettingsArgs({ subModel: 'xcustom:::mine' }).ok).toBe(true)
        for (const id of ['', 'no-such-model', 'pluginmodel:::x', 'xcustom:::plug', 'xcustom:::other', 'horde:::any', 'hf:::any', 5]) {
            expect(parseSettingsArgs({ aiModel: id }).ok, String(id)).toBe(false)
        }
    })

    test('a refusal names matching listed models, at most 20, and never a custom one', () => {
        setDb({ customModels: [{ id: 'xcustom:::gpt-secret', name: 'gpt secret', format: LLMFormat.OpenAICompatible }] })
        const refused = parseSettingsArgs({ aiModel: 'GPT' })
        const text = refused.ok === false ? refused.error : ''
        const ids = text.split('Matching ids: ')[1].replace(/\.$/, '').split(', ')
        expect(ids.length).toBeGreaterThan(0)
        expect(ids.length).toBeLessThanOrEqual(20)
        for (const id of ids) expect(parseSettingsArgs({ aiModel: id }).ok, id).toBe(true)
        expect(text).not.toContain('secret')
    })

    test('the card reads the names of the old and the new model after the module facts', async () => {
        setDb({ aiModel: 'old-id', customModels: [{ id: 'xcustom:::mine', name: 'Mine', format: LLMFormat.OpenAICompatible }] })
        seed(await draftOf({ aiModel: 'xcustom:::mine', enableModules: ['A'] }))
        const read = await readIrisCard('c1', 'a1', 1)
        expect(read.kind === 'live-owned' && read.facts).toEqual([{ id: 'A', name: 'Mod A', lowLevel: false }, { id: 'old-id', name: 'old-id', lowLevel: false }, { id: 'xcustom:::mine', name: 'Mine', lowLevel: false }])
    })

    test('a custom model deleted after the card was made is not written', async () => {
        setDb({ aiModel: 'old', customModels: [{ id: 'xcustom:::mine', name: 'Mine', format: LLMFormat.OpenAICompatible }] })
        const proposal = await proposalOf({ aiModel: 'xcustom:::mine' })
        db().customModels = []
        const held = context()
        expect(await applyOwnedCard(proposal, held)).toEqual({ kind: 'ignored' })
        expect(held.decisions).toEqual([])
        expect(db().aiModel).toBe('old')
    })
})

describe('S-T13 switches and the look', () => {
    test('a switch is written as a boolean, one the database lacks counts as off, and the note names it', async () => {
        setDb({ swipe: true })
        expect((await propose({ textBorder: false })).text).toContain('already')
        seed(await draftOf({ swipe: false, textBorder: true, zoomsize: 120 }))
        looks.length = 0
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect([db().swipe, db().textBorder, db().zoomsize]).toEqual([false, true, 120])
        expect(looks).toEqual([['zoomsize', 'textBorder', 'swipe']])
        const found = stateOf()
        expect(found?.kind === 'decided' && irisCardOutcomeText(found.item)).toBe(`Applied to ${language.iris.ownedSettingsName}: ${language.UISize}, ${language.textBorder}, ${language.SwipeRegenerate}`)
    })
})

describe('S-T6 the enabled module list', () => {
    test('an unknown id is refused with the generic text; an id that is already on has nothing to do', async () => {
        const unknown = await propose({ enableModules: ['nope'] })
        expect(unknown.items).toEqual([])
        expect(unknown.text).toBe(`Error: ${MODULE_TOGGLE_REFUSED}`)
        setDb({ enabledModules: ['A'] })
        const already = await propose({ enableModules: ['A'] })
        expect(already.items).toEqual([])
        expect(already.text).toContain('already on')
    })

    test('an enabled list that is not an array is refused at propose, at read and in the block, with nothing thrown or decided', async () => {
        const proposal = await proposalOf({ enableModules: ['A'] })
        const card = await draftOf({ enableModules: ['A'] })
        seed(card)
        db().enabledModules = 'broken'
        expect((await propose({ enableModules: ['A'] })).items).toEqual([])
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'unusable' })
        const held = context()
        expect(await applyOwnedCard(proposal, held)).toEqual({ kind: 'ignored' })
        expect(held.decisions).toEqual([])
        expect(db().enabledModules).toBe('broken')
    })

    test('an id held twice in the enabled list cannot be turned off: refused at propose, changed at read, nothing decided in the block', async () => {
        setDb({ enabledModules: ['A'] })
        const proposal = await proposalOf({ disableModules: ['A'] })
        const card = await draftOf({ disableModules: ['A'] })
        seed(card)
        db().enabledModules = ['A', 'A']
        const refused = await propose({ disableModules: ['A'] })
        expect(refused.items).toEqual([])
        expect(refused.text).toContain('more than once')
        expect(await readIrisCard('c1', 'a1', 1)).toEqual({ kind: 'changed' })
        const held = context()
        expect(await applyOwnedCard(proposal, held)).toEqual({ kind: 'ignored' })
        expect(held.decisions).toEqual([])
        expect(db().enabledModules).toEqual(['A', 'A'])
    })

    test('an applied enable is in the list, in the store2 frames and in the database block of a .bin', async () => {
        seed(await draftOf({ enableModules: ['A'], temperature: 90 }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(db().enabledModules).toEqual(['A'])
        expect(db().temperature).toBe(90)
        const small = buildSmall(1) as unknown as Obj
        const source = asDatabase({ ...small, enabledModules: [...(db().enabledModules as string[])], temperature: db().temperature } as Obj)
        const back = assembleDatabase(roundTrip(source).first.manifest, unitMapSource(roundTrip(source).first.units)) as unknown as Obj
        expect(back.enabledModules).toEqual(['A'])
        expect(back.temperature).toBe(90)
    })
})

describe('S-C1 the applied values in the upstream database block', () => {
    test('the values of an applied settings card are carried by the legacy block format a .bin database entry holds', async () => {
        seed(await draftOf({ temperature: 90, maxResponse: 512, theme: 'waifu', lineHeight: 1.5, enableModules: ['B'] }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        const keep = { temperature: db().temperature, maxResponse: db().maxResponse, theme: db().theme, lineHeight: db().lineHeight, enabledModules: db().enabledModules }
        const decoded = await decodeRisuSave(encodeRisuSaveLegacy({ ...keep, modules: [], characters: [] }))
        expect(decoded).toMatchObject({ temperature: 90, maxResponse: 512, theme: 'waifu', lineHeight: 1.5, enabledModules: ['B'] })
    })
})

describe('S-T7 the tool is offered to a Hybrid app-data run that may propose', () => {
    test('advertised with propose; not on a read-only or a no-propose run', () => {
        const names = (input: Parameters<typeof advertisedFor>[0]) => advertisedFor(input).tools.map((tool) => tool.name)
        expect(names({ mode: 'hybrid', workspace: null, appData: true, propose: true })).toContain(SETTINGS)
        expect(names({ mode: 'hybrid', workspace: null, appData: true })).not.toContain(SETTINGS)
        expect(names({ mode: 'utility', workspace: null, appData: true, propose: true, readOnly: true })).not.toContain(SETTINGS)
        expect(names({ mode: 'hybrid', workspace: null, propose: true })).not.toContain(SETTINGS)
    })
})

/** One toggle refused at the three sites for the same cause: the propose tool, the reader (the cause appeared after the card was stored) and Apply's block (after the proposal was built). */
async function refusedEverywhere(label: string, plain: () => Row[], broken: () => Row[], enabled: string[], direction: 'enable' | 'disable'): Promise<void> {
    const args = direction === 'enable' ? { enableModules: ['X'] } : { disableModules: ['X'] }
    setDb({ modules: broken(), enabledModules: [...enabled] })
    const atPropose = await propose(args)
    expect(atPropose.items, `${label} ${direction} propose stored`).toEqual([])
    expect(atPropose.text, `${label} ${direction} propose text`).toBe(`Error: ${MODULE_TOGGLE_REFUSED}`)

    setDb({ modules: plain(), enabledModules: [...enabled] })
    const card = await draftOf(args)
    const proposal = await proposalOf(args)
    seed(card)
    evictIrisCards('c1')
    db().modules = broken()
    expect(await readIrisCard('c1', 'a1', 1), `${label} ${direction} read`).toEqual({ kind: 'unusable' })
    const held = context()
    expect(await applyOwnedCard(proposal, held), `${label} ${direction} block`).toEqual({ kind: 'ignored' })
    expect(held.decisions).toEqual([])
    expect(db().enabledModules).toEqual(enabled)
}

const BOTH = ['enable', 'disable'] as const
const enabledFor = (direction: 'enable' | 'disable'): string[] => (direction === 'enable' ? [] : ['X'])

describe('S-T8a a module that carries an MCP server is never toggled', () => {
    for (const direction of BOTH) {
        test(`resident, ${direction}`, async () => {
            await refusedEverywhere('resident own-id mcp', () => [body('X')], () => [body('X', { mcp })], enabledFor(direction), direction)
        })
        test(`stub, ${direction}`, async () => {
            await refusedEverywhere('stub own-id mcp', () => [body('X')], () => [stubOf(body('X', { mcp }))], enabledFor(direction), direction)
        })
    }
})

describe('S-T8b a row that another row answers to is never toggled', () => {
    const holders: Array<[string, Row]> = [
        ['MCP resident holder', body('Z', { namespace: 'X', mcp })],
        ['MCP stub holder', stubOf(body('Z', { namespace: 'X', mcp }))],
        ['non-MCP resident holder', body('Z', { namespace: 'X' })],
        ['holder with an id that is not a string', body('Z', { namespace: 'X', mcp, id: 7 as unknown as string })],
    ]
    for (const [label, holder] of holders) {
        for (const direction of BOTH) {
            test(`${label}, ${direction}`, async () => {
                await refusedEverywhere(label, () => [body('X')], () => [body('X'), holder], enabledFor(direction), direction)
            })
        }
    }

    test('an empty namespace on another row, and a row whose namespace is its own id, do not refuse', async () => {
        setDb({ modules: [body('X'), body('Z', { namespace: '' })] })
        expect((await propose({ enableModules: ['X'] })).items).toHaveLength(1)
        setDb({ modules: [body('X', { namespace: 'X' })] })
        expect((await propose({ enableModules: ['X'] })).items).toHaveLength(1)
    })
})

describe('S-T8d the dedup shadow', () => {
    for (const direction of BOTH) {
        test(`an MCP row selected only through Y is hidden by a same-id row once X is added: ${direction}`, async () => {
            const shadow = [body('X'), body('Z', { namespace: 'X' }), body('Z', { namespace: 'Y', mcp })]
            await refusedEverywhere('shadow', () => [body('X')], () => shadow, ['Y', ...enabledFor(direction)], direction)
        })
    }
})

describe('S-T8f the refusal says nothing about why', () => {
    test('every refusal is byte-identical and names no MCP word, no URL and no module name', async () => {
        const cases: Array<[string, Row[], string[]]> = [
            ['own-id mcp', [body('X', { mcp })], []],
            ['own-id stub mcp', [stubOf(body('X', { mcp }))], []],
            ['mcp holder', [body('X'), body('Z', { namespace: 'X', mcp })], []],
            ['non-mcp holder', [body('X'), body('Z', { namespace: 'X' })], []],
            ['shadow', [body('X'), body('Z', { namespace: 'X' }), body('Z', { namespace: 'Y', mcp })], ['Y']],
            ['unknown id', [body('A')], []],
        ]
        const texts = new Set<string>()
        for (const [label, rows, enabled] of cases) {
            setDb({ modules: rows, enabledModules: enabled })
            const refused = await propose({ enableModules: ['X'] })
            expect(refused.items, label).toEqual([])
            texts.add(refused.text)
        }
        expect([...texts]).toEqual([`Error: ${MODULE_TOGGLE_REFUSED}`])
        const text = [...texts][0]
        expect(text.toLowerCase()).not.toContain('mcp')
        expect(text).not.toContain(MCP_URL)
        expect(text).not.toContain('Mod ')
    })
})

describe('S-T9 the Low Level Access fact', () => {
    async function factsOf(args: Record<string, unknown>) {
        seed(await draftOf(args))
        const read = await readIrisCard('c1', 'a1', 1)
        if (read.kind !== 'live-owned') throw new Error(`read ${read.kind}`)
        return read.facts
    }

    test('an enable of a resident with Low Level Access on, and of a stub that carries it, shows the fact; false does not', async () => {
        setDb({ modules: [body('A', { lowLevelAccess: true }), stubOf(body('B', { lowLevelAccess: true })), body('C', { lowLevelAccess: false })] })
        expect(await factsOf({ enableModules: ['A', 'B', 'C'] })).toEqual([
            { id: 'A', name: 'Mod A', lowLevel: true }, { id: 'B', name: 'Mod B', lowLevel: true }, { id: 'C', name: 'Mod C', lowLevel: false },
        ])
    })

    test('a disable never shows the fact, and the flag is the module\'s own, not hideIcon', async () => {
        setDb({ modules: [body('A', { lowLevelAccess: true }), body('B', { hideIcon: true })], enabledModules: ['A'] })
        expect(await factsOf({ disableModules: ['A'] })).toEqual([{ id: 'A', name: 'Mod A', lowLevel: false }])
        setDb({ modules: [body('A', { lowLevelAccess: true }), body('B', { hideIcon: true })], enabledModules: [] })
        expect(await factsOf({ enableModules: ['B'] })).toEqual([{ id: 'B', name: 'Mod B', lowLevel: false }])
    })
})

describe('S-T10 the outcome is decided before anything is written', () => {
    test('a read-only record writes nothing: the card stays pending and no value changes', async () => {
        seedMode('future', await draftOf({ temperature: 90, enableModules: ['A'] }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toEqual({ kind: 'ignored' })
        expect(db().temperature).toBe(80)
        expect(db().enabledModules).toEqual([])
        expect(stateOf()).toMatchObject({ kind: 'pending' })
    })

    test('a stored outcome comes before the writes: the values are still the old ones when the decision is made', async () => {
        const proposal = await proposalOf({ temperature: 90, enableModules: ['A'] })
        let seenAtDecision: unknown = null
        const held = context({ decide: () => { seenAtDecision = { temperature: db().temperature, enabled: [...(db().enabledModules as string[])] }; return true } })
        expect(await applyOwnedCard(proposal, held)).toMatchObject({ kind: 'decided', decision: 'applied' })
        expect(seenAtDecision).toEqual({ temperature: 80, enabled: [] })
        expect(db().temperature).toBe(90)
        expect(db().enabledModules).toEqual(['A'])
    })
})

describe('S-T11 a change that changes nothing', () => {
    test('a value equal to the stored one is refused at propose', async () => {
        const same = await propose({ temperature: 80 })
        expect(same.items).toEqual([])
        expect(same.text).toContain('already')
        expect((await propose({ theme: '' })).items).toEqual([])
    })
})

describe('N-T1 what the model is told', () => {
    test('a decided settings card is named "Settings" and lists the keys it changed', async () => {
        seed(await draftOf({ temperature: 90, enableModules: ['A'] }))
        expect(await applyHybridCard('c1', 'a1', 1, deps())).toMatchObject({ kind: 'decided', decision: 'applied' })
        const found = stateOf()
        const item = found !== undefined && found.kind === 'decided' ? found.item : null
        expect(item).not.toBeNull()
        expect(irisCardOutcomeText(item!)).toBe(`Applied to ${language.iris.ownedSettingsName}: ${language.temperature}, Modules (1)`)
    })
})
