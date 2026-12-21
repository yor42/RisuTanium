// @vitest-environment jsdom
// A preset slot and the working settings own separate containers: `presetFromWorkingSettings` and `setPreset` hand every
// object-valued field across as a copy, so an in-place edit of the working settings never rewrites a stored preset that
// the user did not touch, and `setPreset` never writes into the slot's own NAISettings. Reproducers use plain JSON for the
// producers and the real `$state` root for the switch and save flows; the G-B and G-F rows are compatibility guards that
// also hold before the copies exist.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('../../globalApi.svelte'))

import { DBState } from '../../stores.svelte'
import {
    appendWorkingSettingsPreset, changeToPreset, presetFromWorkingSettings, saveCurrentPreset, setPreset,
    type Database, type WorkingPresetSource, type botPreset,
} from '../database.svelte'
import { PRESET_RECORD_FIELDS } from '../store2/fastForward/records'
import { SLOT_SOURCE, type PresetRecordField } from '../presetSlotSync.svelte'
import { prebuiltPresets } from '../../process/templates/templates'
import { seedPresetDb } from '../../studio/edit/tests/presetFixture.test-helpers'

type Plain = Record<string, unknown>

const asDb = (value: Plain): Database => value as unknown as Database
const asWorking = (value: Plain): WorkingPresetSource => value as unknown as WorkingPresetSource
const asSlot = (value: Plain): botPreset => value as unknown as botPreset
const snap = (value: unknown): unknown => $state.snapshot(value)
/** Undefined-valued keys are kept visible, so "present and undefined" differs from "absent" in a golden. */
const enc = (value: unknown): string => JSON.stringify(value, (_key, item) => item === undefined ? '<undefined>' : item)

interface FieldRow {
    name: string
    dbKey: string
    slotKey: string
    seed: () => unknown
    /** An in-place edit of the working container, the kind a settings editor makes. */
    mutate: (container: unknown) => void
}

const NAI_SEED = () => ({ topK: 1, cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 })
const DYNAMIC_SEED = () => ({
    autoAdjustSchema: true, dynamicMessages: false, dynamicMemory: false, dynamicResponseTiming: false,
    dynamicOutputPrompt: false, showTypingEffect: false, dynamicRequest: false,
})

const FIELDS: FieldRow[] = [
    { name: 'formatingOrder', dbKey: 'formatingOrder', slotKey: 'formatingOrder', seed: () => ['main', 'chats'], mutate: (c) => { (c as string[]).push('x') } },
    { name: 'bias', dbKey: 'bias', slotKey: 'bias', seed: () => [['tok', 5]], mutate: (c) => { (c as [string, number][])[0][1] = 9 } },
    { name: 'localStopStrings', dbKey: 'localStopStrings', slotKey: 'localStopStrings', seed: () => ['###'], mutate: (c) => { (c as string[]).push('x') } },
    {
        name: 'openrouterProvider', dbKey: 'openrouterProvider', slotKey: 'openrouterProvider',
        seed: () => ({ order: ['o1'], only: ['n1'], ignore: [], futureKey: { nested: ['f'] } }),
        mutate: (c) => { (c as { order: string[] }).order[0] = 'z'; (c as { order: string[] }).order.push('b') },
    },
    {
        name: 'presetRegex', dbKey: 'presetRegex', slotKey: 'regex',
        seed: () => [{ comment: 'c', in: 'i', out: 'o', type: 'editinput', x_future: { a: 1 } }],
        mutate: (c) => { (c as { out: string }[])[0].out = 'c2' },
    },
    { name: 'dynamicOutput', dbKey: 'dynamicOutput', slotKey: 'dynamicOutput', seed: DYNAMIC_SEED, mutate: (c) => { (c as { dynamicMemory: boolean }).dynamicMemory = true } },
    { name: 'NAIsettings', dbKey: 'NAIsettings', slotKey: 'NAISettings', seed: NAI_SEED, mutate: (c) => { (c as { topK: number }).topK = 99 } },
]
/** The fields `presetFromWorkingSettings` used to hand across by reference. */
const PRODUCER_ONE_FIELDS = FIELDS.filter((row) => row.name !== 'NAIsettings')

/** Plain JSON working settings holding every field of FIELDS, as the store loads them. */
function workingPlain(): Plain {
    const working: Plain = {
        apiType: 'a', mainPrompt: 'm0', jailbreak: 'j0', globalNote: 'g0', temperature: 70, top_p: 0.9, top_k: 5,
        maxContext: 4000, maxResponse: 300, aiModel: 'model', subModel: 'sub', ooba: { a: 1 },
        reasoningEffort: 1, thinkingType: 'budget', verbosity: 1, presetFieldLocks: [],
    }
    for (const row of FIELDS) {
        working[row.dbKey] = row.seed()
    }
    return working
}

/** A plain JSON slot holding every field of FIELDS; `NAISettings` carries the three keys `setPreset` would otherwise add. */
function slotPlain(name = 'S'): Plain {
    const slot: Plain = { name, mainPrompt: `${name} prompt` }
    for (const row of FIELDS) {
        slot[row.slotKey] = row.seed()
    }
    return slot
}

const rootDb = (): Plain => DBState.db as unknown as Plain
const slotOf = (index: number): Plain => DBState.db.botPresets[index] as unknown as Plain

/** Two stored presets on the real root, the first active. Slot 1 carries NAISettings without the three optional keys. */
function seedRoot(): void {
    const second = slotPlain('B')
    second.NAISettings = { topK: 3 }
    seedPresetDb([asSlot(slotPlain('A')), asSlot(second)], 0, '')
}

describe('R-P1: presetFromWorkingSettings gives the preset its own containers', () => {
    test.each(PRODUCER_ONE_FIELDS)('R-P1 $name', (row) => {
        const db = workingPlain()
        const slot = presetFromWorkingSettings(asWorking(db), 'P', '') as unknown as Plain
        expect(slot[row.slotKey]).not.toBe(db[row.dbKey])
        expect(slot[row.slotKey]).toEqual(row.seed())
        row.mutate(db[row.dbKey])
        expect(db[row.dbKey]).not.toEqual(row.seed())
        expect(slot[row.slotKey]).toEqual(row.seed())
    })
})

describe('R-P2: setPreset gives the working settings their own containers', () => {
    test.each(FIELDS)('R-P2 $name', (row) => {
        const db = workingPlain()
        const slot = slotPlain()
        setPreset(asDb(db), asSlot(slot))
        expect(db[row.dbKey]).not.toBe(slot[row.slotKey])
        expect(db[row.dbKey]).toEqual(row.seed())
        row.mutate(db[row.dbKey])
        expect(db[row.dbKey]).not.toEqual(row.seed())
        expect(slot[row.slotKey]).toEqual(row.seed())
    })
})

describe('R-N1: setPreset never writes into the slot NAISettings', () => {
    test('a slot NAISettings without the optional keys stays as it was; the working copy gets the defaults', () => {
        const db = workingPlain()
        const slot = slotPlain()
        slot.NAISettings = { topK: 3 }
        setPreset(asDb(db), asSlot(slot))
        const stored = slot.NAISettings as Plain
        expect(Object.hasOwn(stored, 'cfg_scale')).toBe(false)
        expect(Object.hasOwn(stored, 'mirostat_tau')).toBe(false)
        expect(Object.hasOwn(stored, 'mirostat_lr')).toBe(false)
        expect(db.NAIsettings).toEqual({ topK: 3, cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 })
    })
})

describe('R-S: a working edit reaches no stored preset on the real root', () => {
    beforeEach(() => {
        seedRoot()
    })

    test.each(FIELDS)('R-S1 $name: a new preset and the previous one keep their containers', (row) => {
        const seed0 = snap(slotOf(0))
        changeToPreset(0, false)
        appendWorkingSettingsPreset(DBState.db)
        const slot2 = snap(slotOf(2))
        expect(slot2).toMatchObject({ [row.slotKey]: row.seed() })
        row.mutate(rootDb()[row.dbKey])
        expect(snap(rootDb()[row.dbKey])).not.toEqual(row.seed())
        expect(snap(slotOf(0))).toEqual(seed0)
        expect(snap(slotOf(2))).toEqual(slot2)
    })

    test.each(FIELDS)('R-S2 $name: the switched-to preset is reached only through the slot sync', (row) => {
        changeToPreset(0, false)
        changeToPreset(1)
        const seed0 = snap(slotOf(0))
        const seed1 = snap(slotOf(1))
        row.mutate(rootDb()[row.dbKey])
        expect(snap(rootDb()[row.dbKey])).not.toEqual(row.seed())
        expect(snap(slotOf(1))).toEqual(seed1)
        expect(snap(slotOf(0))).toEqual(seed0)
    })

    test('R-S3: saveCurrentPreset stores copies', () => {
        changeToPreset(0, false)
        saveCurrentPreset()
        for (const row of FIELDS) {
            expect(slotOf(0)[row.slotKey], row.name).not.toBe(rootDb()[row.dbKey])
        }
        const stored = snap(slotOf(0))
        for (const row of FIELDS) {
            row.mutate(rootDb()[row.dbKey])
        }
        expect(snap(slotOf(0))).toEqual(stored)
    })

    test('R-S4: switching to a slot whose NAISettings lacks the optional keys leaves the slot as it was', () => {
        const seed1 = snap(slotOf(1))
        changeToPreset(1, false)
        expect(snap(slotOf(1))).toEqual(seed1)
        expect(snap(rootDb().NAIsettings)).toEqual({ topK: 3, cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 })
    })
})

describe('R-F1: the first-run call never aliases the prebuilt constant', () => {
    test('setPreset(db, prebuiltPresets.OAI2) leaves the constant untouched and unshared', () => {
        const oai = prebuiltPresets.OAI2 as unknown as Plain
        const before = JSON.stringify(oai)
        const db = workingPlain()
        db.NAIsettings = {}
        setPreset(asDb(db), prebuiltPresets.OAI2 as unknown as botPreset)
        for (const [dbKey, slotKey] of [['formatingOrder', 'formatingOrder'], ['bias', 'bias'], ['NAIsettings', 'NAISettings'], ['openrouterProvider', 'openrouterProvider']]) {
            expect(typeof oai[slotKey], slotKey).toBe('object')
            expect(db[dbKey], dbKey).not.toBe(oai[slotKey])
        }
        ;(db.formatingOrder as unknown[]).push('x')
        ;(db.bias as unknown[]).push(['t', 1])
        ;(db.NAIsettings as Plain).topK = 99
        ;(db.openrouterProvider as Plain).extra = 1
        expect(JSON.stringify(oai)).toBe(before)
    })
})

// Every field of the preset record, populated: a field added to PRESET_RECORD_FIELDS fails the type check here until it
// gets a value, so the walks below see it.
function workingRecord(): Record<PresetRecordField, unknown> {
    return {
        apiType: 'openai', localNetworkMode: false, localNetworkTimeoutSec: 60, mainPrompt: 'm', jailbreak: 'j', globalNote: 'g',
        temperature: 70, maxContext: 4000, maxResponse: 300, frequencyPenalty: 70, PresensePenalty: 70,
        formatingOrder: ['main', 'chats'], aiModel: 'model', subModel: 'sub', currentPluginProvider: '',
        textgenWebUIStreamURL: '', textgenWebUIBlockingURL: '', promptPreprocess: false, bias: [['tok', 5]], koboldURL: '',
        proxyConnectionId: '', ooba: { max_new_tokens: 1, nested: { a: [1] } }, ainconfig: { top_p: 1, nested: { a: [1] } },
        openrouterRequestModel: '', openrouterRequestModelName: '', proxyRequestModel: '', NAIsettings: NAI_SEED(), autoSuggestPrompt: '', autoSuggestPrefix: '',
        autoSuggestClean: true, promptTemplate: [{ type: 'plain', type2: 'main', text: 't', role: 'system' }],
        NAIadventure: false, NAIappendName: false, localStopStrings: ['###'], customProxyRequestModel: '',
        reverseProxyOobaArgs: { mode: 'instruct', nested: { a: [1] } }, top_p: 1,
        promptSettings: { assistantPrefill: '', postEndInnerFormat: '', sendChatAsSystem: false, sendName: false, utilOverride: false, maxThoughtTagDepth: -1 },
        repetition_penalty: 1, min_p: 0, top_a: 0, openrouterProvider: { order: ['o1'], only: ['n1'], ignore: [], futureKey: { nested: ['f'] } },
        useInstructPrompt: false, customPromptTemplateToggle: '', templateDefaultVariables: '', moduleIntergration: '', top_k: 5,
        instructChatTemplate: '', JinjaTemplate: '', jsonSchemaEnabled: false, jsonSchema: '', strictJsonSchema: true,
        extractJson: '', groupOtherBotRole: 'user', groupTemplate: '', seperateParametersEnabled: false, customAPIFormat: 0,
        systemContentReplacement: '', systemRoleReplacement: 'user', customFlags: [1], enableCustomFlags: false,
        presetRegex: [{ comment: 'c', in: 'i', out: 'o', type: 'editinput', x_future: { a: 1 } }],
        reasoningEffort: 0, thinkingTokens: null, thinkingType: 'budget', deepseekThinkingType: 'off', adaptiveThinkingEffort: 'high',
        deepseekReasoningEffort: 'high', outputImageModal: false, seperateModelsForAxModels: false,
        seperateModels: { memory: '', emotion: '', translate: '', otherAx: '' },
        fallbackModels: { memory: [], emotion: [], translate: [], otherAx: [], model: [] }, fallbackWhenBlankResponse: false,
        seperateParameters: { memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} }, modelTools: ['x'], verbosity: 1,
        dynamicOutput: DYNAMIC_SEED(),
    }
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

/** Every object reachable from `root`, the root included. */
function reachable(root: unknown, into: Set<object> = new Set()): Set<object> {
    if (!isObject(root) || into.has(root)) {
        return into
    }
    into.add(root)
    for (const item of Object.values(root)) {
        reachable(item, into)
    }
    return into
}

const sharesAny = (left: unknown, right: unknown): boolean => {
    const other = reachable(right)
    return [...reachable(left)].some((item) => other.has(item))
}

/** The working fields of the fixture that hold an object, sorted. */
const fixtureObjectFields = (): string[] => {
    const record = workingRecord()
    return PRESET_RECORD_FIELDS.filter((field) => isObject(record[field])).sort()
}

describe('G-OWN: no object-valued field is shared between a slot and the working settings', () => {
    test('the fixture holds a value for every field of the preset record', () => {
        const record = workingRecord()
        for (const field of PRESET_RECORD_FIELDS) {
            expect(record[field], field).not.toBeUndefined()
        }
    })

    test('G-OWN1: presetFromWorkingSettings shares no object with its source', () => {
        const fx: Plain = { ...workingRecord(), presetFieldLocks: [] }
        const made = presetFromWorkingSettings(asWorking(fx), 'P', '') as unknown as Plain
        const compared: string[] = []
        const shared: string[] = []
        for (const [slotKey, value] of Object.entries(made)) {
            const workKey = SLOT_SOURCE.get(slotKey)
            if (workKey === undefined || !isObject(value)) {
                continue
            }
            compared.push(workKey)
            if (sharesAny(value, fx[workKey])) {
                shared.push(slotKey)
            }
        }
        expect(compared.sort()).toEqual(fixtureObjectFields())
        expect(shared.sort()).toEqual([])
    })

    test('G-OWN2: setPreset shares no object with its slot', () => {
        const fx: Plain = { ...workingRecord(), presetFieldLocks: [] }
        const slot: Plain = { name: 'S' }
        for (const [slotKey, workKey] of SLOT_SOURCE) {
            if (isObject(fx[workKey])) {
                slot[slotKey] = JSON.parse(JSON.stringify(fx[workKey]))
            }
        }
        const db: Plain = { ...workingRecord(), presetFieldLocks: [] }
        setPreset(asDb(db), asSlot(slot))
        const compared: string[] = []
        const shared: string[] = []
        for (const [slotKey, workKey] of SLOT_SOURCE) {
            if (!isObject(slot[slotKey]) || !isObject(db[workKey])) {
                continue
            }
            compared.push(workKey)
            if (sharesAny(db[workKey], slot[slotKey])) {
                shared.push(workKey)
            }
        }
        expect(compared.sort()).toEqual(fixtureObjectFields())
        expect(shared.sort()).toEqual([])
    })
})

const pick = (source: Plain): Plain => Object.fromEntries(PRESET_RECORD_FIELDS.map((field) => [field, source[field]]))

function goldenB1(): string {
    return enc(presetFromWorkingSettings(asWorking(workingPlain()), 'P', ''))
}

function goldenB2Plain(): string {
    const db = workingPlain()
    setPreset(asDb(db), asSlot(slotPlain()))
    return enc(pick(db))
}

function goldenB2Root(): string {
    seedRoot()
    changeToPreset(1, false)
    return enc(pick(snap(DBState.db) as Plain))
}

function goldenB3(): string {
    const out: Plain = {}
    for (const row of FIELDS) {
        for (const mode of ['absent', 'null']) {
            if (mode === 'null' && !['dynamicOutput', 'localStopStrings', 'openrouterProvider'].includes(row.name)) {
                continue
            }
            const working = workingPlain()
            if (mode === 'absent') {
                delete working[row.dbKey]
            } else {
                working[row.dbKey] = null
            }
            const made = presetFromWorkingSettings(asWorking(working), 'P', '') as unknown as Plain
            out[`p1 ${mode} ${row.name}`] = FIELDS.map((item) => made[item.slotKey])

            const slot = slotPlain()
            if (mode === 'absent') {
                delete slot[row.slotKey]
            } else {
                slot[row.slotKey] = null
            }
            const db = workingPlain()
            setPreset(asDb(db), asSlot(slot))
            out[`p2 ${mode} ${row.name}`] = FIELDS.map((item) => db[item.dbKey])
        }
    }
    return enc(out)
}

describe('G-B: produced values are unchanged by the copies (compatibility guards, pass before and after)', () => {
    test('G-B1: presetFromWorkingSettings over plain JSON', () => {
        expect(goldenB1()).toBe(GOLDEN_B1)
    })

    test('G-B2: setPreset over plain JSON, and a switch on the real root', () => {
        expect(goldenB2Plain()).toBe(GOLDEN_B2_PLAIN)
        expect(goldenB2Root()).toBe(GOLDEN_B2_ROOT)
    })

    test('G-B3: absent and null containers', () => {
        expect(goldenB3()).toBe(GOLDEN_B3)
    })
})

describe('G-F: fallbacks keep their trigger sets (compatibility guards, pass before and after)', () => {
    test('G-F1: producer 1 over a db lacking the fields', () => {
        const made = presetFromWorkingSettings(asWorking({}), 'P', '') as unknown as Plain
        for (const key of ['formatingOrder', 'bias', 'localStopStrings', 'openrouterProvider', 'regex']) {
            expect(Object.hasOwn(made, key), key).toBe(true)
            expect(made[key], key).toBeUndefined()
        }
        expect(made.dynamicOutput).toBeNull()
        expect((presetFromWorkingSettings(asWorking({ dynamicOutput: null }), 'P', '') as unknown as Plain).dynamicOutput).toBeNull()
    })

    test('G-F2: setPreset keeps null as null and absent as undefined for the three raw containers', () => {
        for (const key of ['localStopStrings', 'openrouterProvider', 'dynamicOutput']) {
            const nulled = workingPlain()
            const slotNull = slotPlain()
            slotNull[key] = null
            setPreset(asDb(nulled), asSlot(slotNull))
            expect(nulled[key], key).toBeNull()
            const absent = workingPlain()
            const slotAbsent = slotPlain()
            delete slotAbsent[key]
            setPreset(asDb(absent), asSlot(slotAbsent))
            expect(absent[key], key).toBeUndefined()
        }
    })

    test('G-F3: a slot regex that is absent or null gives an empty list', () => {
        for (const mode of ['absent', 'null']) {
            const db = workingPlain()
            const slot = slotPlain()
            if (mode === 'absent') {
                delete slot.regex
            } else {
                slot.regex = null
            }
            setPreset(asDb(db), asSlot(slot))
            expect(db.presetRegex, mode).toEqual([])
        }
    })

    test('G-F4: a slot lacking formatingOrder, bias and NAISettings leaves the working objects in place', () => {
        const db = workingPlain()
        db.NAIsettings = { topK: 1 }
        const order = db.formatingOrder
        const bias = db.bias
        const nai = db.NAIsettings
        const slot = slotPlain()
        delete slot.formatingOrder
        delete slot.bias
        delete slot.NAISettings
        setPreset(asDb(db), asSlot(slot))
        expect(db.formatingOrder).toBe(order)
        expect(db.bias).toBe(bias)
        expect(db.NAIsettings).toBe(nai)
        expect(nai).toEqual({ topK: 1, cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 })
    })

    test('G-F5: a produced container equals its source on the real root', () => {
        seedRoot()
        changeToPreset(0, false)
        appendWorkingSettingsPreset(DBState.db)
        for (const row of FIELDS) {
            expect(snap(slotOf(2)[row.slotKey]), row.name).toEqual(row.seed())
            expect(snap(rootDb()[row.dbKey]), row.name).toEqual(row.seed())
        }
    })
})

// Captured from the producers before the containers were copied; a change of value, key order or an
// undefined-versus-absent key fails these.
const GOLDEN_B1 = "{\"name\":\"P\",\"apiType\":\"a\",\"openAIKey\":\"\",\"localNetworkMode\":\"<undefined>\",\"localNetworkTimeoutSec\":\"<undefined>\",\"mainPrompt\":\"m0\",\"jailbreak\":\"j0\",\"globalNote\":\"g0\",\"temperature\":70,\"maxContext\":4000,\"maxResponse\":300,\"frequencyPenalty\":\"<undefined>\",\"PresensePenalty\":\"<undefined>\",\"formatingOrder\":[\"main\",\"chats\"],\"aiModel\":\"model\",\"subModel\":\"sub\",\"currentPluginProvider\":\"<undefined>\",\"textgenWebUIStreamURL\":\"<undefined>\",\"textgenWebUIBlockingURL\":\"<undefined>\",\"forceReplaceUrl\":\"\",\"promptPreprocess\":\"<undefined>\",\"bias\":[[\"tok\",5]],\"koboldURL\":\"<undefined>\",\"proxyKey\":\"\",\"proxyConnectionId\":\"\",\"ooba\":{\"a\":1},\"ainconfig\":\"<undefined>\",\"proxyRequestModel\":\"<undefined>\",\"openrouterRequestModel\":\"<undefined>\",\"openrouterRequestModelName\":\"<undefined>\",\"NAISettings\":{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1},\"promptTemplate\":null,\"NAIadventure\":false,\"NAIappendName\":false,\"localStopStrings\":[\"###\"],\"autoSuggestPrompt\":\"<undefined>\",\"autoSuggestPrefix\":\"<undefined>\",\"autoSuggestClean\":\"<undefined>\",\"customProxyRequestModel\":\"<undefined>\",\"reverseProxyOobaArgs\":null,\"top_p\":0.9,\"promptSettings\":null,\"repetition_penalty\":\"<undefined>\",\"min_p\":\"<undefined>\",\"top_a\":\"<undefined>\",\"openrouterProvider\":{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},\"useInstructPrompt\":\"<undefined>\",\"customPromptTemplateToggle\":\"\",\"templateDefaultVariables\":\"\",\"moduleIntergration\":\"\",\"top_k\":5,\"instructChatTemplate\":\"<undefined>\",\"JinjaTemplate\":\"\",\"jsonSchemaEnabled\":false,\"jsonSchema\":\"\",\"strictJsonSchema\":true,\"extractJson\":\"\",\"groupOtherBotRole\":\"user\",\"groupTemplate\":\"\",\"seperateParametersEnabled\":false,\"seperateParameters\":\"<undefined>\",\"customAPIFormat\":\"<undefined>\",\"systemContentReplacement\":\"<undefined>\",\"systemRoleReplacement\":\"<undefined>\",\"customFlags\":\"<undefined>\",\"enableCustomFlags\":\"<undefined>\",\"regex\":[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],\"image\":\"\",\"reasonEffort\":1,\"thinkingTokens\":null,\"thinkingType\":\"budget\",\"deepseekThinkingType\":\"off\",\"adaptiveThinkingEffort\":\"high\",\"deepseekReasoningEffort\":\"high\",\"outputImageModal\":false,\"seperateModelsForAxModels\":false,\"seperateModels\":\"<undefined>\",\"modelTools\":\"<undefined>\",\"fallbackModels\":\"<undefined>\",\"fallbackWhenBlankResponse\":false,\"verbosity\":1,\"dynamicOutput\":{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false}}"
const GOLDEN_B2_PLAIN = "{\"apiType\":\"a\",\"localNetworkMode\":\"<undefined>\",\"localNetworkTimeoutSec\":\"<undefined>\",\"mainPrompt\":\"S prompt\",\"jailbreak\":\"j0\",\"globalNote\":\"g0\",\"temperature\":70,\"maxContext\":4000,\"maxResponse\":300,\"frequencyPenalty\":\"<undefined>\",\"PresensePenalty\":\"<undefined>\",\"formatingOrder\":[\"main\",\"chats\"],\"aiModel\":\"model\",\"subModel\":\"sub\",\"currentPluginProvider\":\"<undefined>\",\"textgenWebUIStreamURL\":\"<undefined>\",\"textgenWebUIBlockingURL\":\"<undefined>\",\"promptPreprocess\":\"<undefined>\",\"bias\":[[\"tok\",5]],\"koboldURL\":\"<undefined>\",\"proxyConnectionId\":\"<undefined>\",\"ooba\":{\"a\":1},\"ainconfig\":\"<undefined>\",\"openrouterRequestModel\":\"<undefined>\",\"openrouterRequestModelName\":\"<undefined>\",\"proxyRequestModel\":\"<undefined>\",\"NAIsettings\":{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1},\"autoSuggestPrompt\":\"<undefined>\",\"autoSuggestPrefix\":\"<undefined>\",\"autoSuggestClean\":\"<undefined>\",\"promptTemplate\":null,\"NAIadventure\":\"<undefined>\",\"NAIappendName\":\"<undefined>\",\"localStopStrings\":[\"###\"],\"customProxyRequestModel\":\"\",\"reverseProxyOobaArgs\":{\"mode\":\"instruct\"},\"top_p\":1,\"promptSettings\":{\"assistantPrefill\":\"\",\"postEndInnerFormat\":\"\",\"sendChatAsSystem\":false,\"sendName\":false,\"utilOverride\":false,\"maxThoughtTagDepth\":-1},\"repetition_penalty\":\"<undefined>\",\"min_p\":\"<undefined>\",\"top_a\":\"<undefined>\",\"openrouterProvider\":{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},\"useInstructPrompt\":false,\"customPromptTemplateToggle\":\"\",\"templateDefaultVariables\":\"\",\"moduleIntergration\":\"\",\"top_k\":5,\"instructChatTemplate\":\"<undefined>\",\"JinjaTemplate\":\"<undefined>\",\"jsonSchemaEnabled\":false,\"jsonSchema\":\"\",\"strictJsonSchema\":true,\"extractJson\":\"\",\"groupOtherBotRole\":\"user\",\"groupTemplate\":\"\",\"seperateParametersEnabled\":false,\"customAPIFormat\":0,\"systemContentReplacement\":\"\",\"systemRoleReplacement\":\"user\",\"customFlags\":[],\"enableCustomFlags\":false,\"presetRegex\":[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],\"reasoningEffort\":0,\"thinkingTokens\":null,\"thinkingType\":\"budget\",\"deepseekThinkingType\":\"off\",\"adaptiveThinkingEffort\":\"high\",\"deepseekReasoningEffort\":\"high\",\"outputImageModal\":false,\"seperateModelsForAxModels\":false,\"seperateModels\":{\"memory\":\"\",\"emotion\":\"\",\"translate\":\"\",\"otherAx\":\"\"},\"fallbackModels\":{\"memory\":[],\"emotion\":[],\"translate\":[],\"otherAx\":[],\"model\":[]},\"fallbackWhenBlankResponse\":false,\"seperateParameters\":{\"memory\":{},\"emotion\":{},\"translate\":{},\"otherAx\":{},\"overrides\":{}},\"modelTools\":[],\"verbosity\":1,\"dynamicOutput\":{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false}}"
const GOLDEN_B2_ROOT = "{\"apiType\":\"working-api\",\"localNetworkMode\":\"<undefined>\",\"localNetworkTimeoutSec\":\"<undefined>\",\"mainPrompt\":\"B prompt\",\"jailbreak\":\"<undefined>\",\"globalNote\":\"<undefined>\",\"temperature\":77,\"maxContext\":\"<undefined>\",\"maxResponse\":\"<undefined>\",\"frequencyPenalty\":\"<undefined>\",\"PresensePenalty\":\"<undefined>\",\"formatingOrder\":[\"main\",\"chats\"],\"aiModel\":\"<undefined>\",\"subModel\":\"<undefined>\",\"currentPluginProvider\":\"<undefined>\",\"textgenWebUIStreamURL\":\"<undefined>\",\"textgenWebUIBlockingURL\":\"<undefined>\",\"promptPreprocess\":\"<undefined>\",\"bias\":[[\"tok\",5]],\"koboldURL\":\"<undefined>\",\"proxyConnectionId\":\"<undefined>\",\"ooba\":\"<undefined>\",\"ainconfig\":\"<undefined>\",\"openrouterRequestModel\":\"<undefined>\",\"openrouterRequestModelName\":\"<undefined>\",\"proxyRequestModel\":\"<undefined>\",\"NAIsettings\":{\"topK\":3,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1},\"autoSuggestPrompt\":\"<undefined>\",\"autoSuggestPrefix\":\"<undefined>\",\"autoSuggestClean\":\"<undefined>\",\"promptTemplate\":null,\"NAIadventure\":\"<undefined>\",\"NAIappendName\":\"<undefined>\",\"localStopStrings\":[\"###\"],\"customProxyRequestModel\":\"\",\"reverseProxyOobaArgs\":{\"mode\":\"instruct\"},\"top_p\":1,\"promptSettings\":{\"assistantPrefill\":\"\",\"postEndInnerFormat\":\"\",\"sendChatAsSystem\":false,\"sendName\":false,\"utilOverride\":false,\"maxThoughtTagDepth\":-1},\"repetition_penalty\":\"<undefined>\",\"min_p\":\"<undefined>\",\"top_a\":\"<undefined>\",\"openrouterProvider\":{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},\"useInstructPrompt\":false,\"customPromptTemplateToggle\":\"\",\"templateDefaultVariables\":\"\",\"moduleIntergration\":\"\",\"top_k\":\"<undefined>\",\"instructChatTemplate\":\"<undefined>\",\"JinjaTemplate\":\"<undefined>\",\"jsonSchemaEnabled\":false,\"jsonSchema\":\"\",\"strictJsonSchema\":true,\"extractJson\":\"\",\"groupOtherBotRole\":\"user\",\"groupTemplate\":\"\",\"seperateParametersEnabled\":false,\"customAPIFormat\":0,\"systemContentReplacement\":\"\",\"systemRoleReplacement\":\"user\",\"customFlags\":[],\"enableCustomFlags\":false,\"presetRegex\":[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],\"reasoningEffort\":0,\"thinkingTokens\":null,\"thinkingType\":\"budget\",\"deepseekThinkingType\":\"off\",\"adaptiveThinkingEffort\":\"high\",\"deepseekReasoningEffort\":\"high\",\"outputImageModal\":false,\"seperateModelsForAxModels\":false,\"seperateModels\":{\"memory\":\"\",\"emotion\":\"\",\"translate\":\"\",\"otherAx\":\"\"},\"fallbackModels\":{\"memory\":[],\"emotion\":[],\"translate\":[],\"otherAx\":[],\"model\":[]},\"fallbackWhenBlankResponse\":false,\"seperateParameters\":{\"memory\":{},\"emotion\":{},\"translate\":{},\"otherAx\":{},\"overrides\":{}},\"modelTools\":[],\"verbosity\":1,\"dynamicOutput\":{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false}}"
const GOLDEN_B3 = "{\"p1 absent formatingOrder\":[\"<undefined>\",[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p2 absent formatingOrder\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p1 absent bias\":[[\"main\",\"chats\"],\"<undefined>\",[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p2 absent bias\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p1 absent localStopStrings\":[[\"main\",\"chats\"],[[\"tok\",5]],\"<undefined>\",{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p2 absent localStopStrings\":[[\"main\",\"chats\"],[[\"tok\",5]],\"<undefined>\",{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p1 null localStopStrings\":[[\"main\",\"chats\"],[[\"tok\",5]],null,{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p2 null localStopStrings\":[[\"main\",\"chats\"],[[\"tok\",5]],null,{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p1 absent openrouterProvider\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],\"<undefined>\",[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p2 absent openrouterProvider\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],\"<undefined>\",[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p1 null openrouterProvider\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],null,[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p2 null openrouterProvider\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],null,[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p1 absent presetRegex\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},\"<undefined>\",{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p2 absent presetRegex\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p1 absent dynamicOutput\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],null,{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p2 absent dynamicOutput\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],\"<undefined>\",{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p1 null dynamicOutput\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],null,{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p2 null dynamicOutput\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],null,{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}],\"p1 absent NAIsettings\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},\"<undefined>\"],\"p2 absent NAIsettings\":[[\"main\",\"chats\"],[[\"tok\",5]],[\"###\"],{\"order\":[\"o1\"],\"only\":[\"n1\"],\"ignore\":[],\"futureKey\":{\"nested\":[\"f\"]}},[{\"comment\":\"c\",\"in\":\"i\",\"out\":\"o\",\"type\":\"editinput\",\"x_future\":{\"a\":1}}],{\"autoAdjustSchema\":true,\"dynamicMessages\":false,\"dynamicMemory\":false,\"dynamicResponseTiming\":false,\"dynamicOutputPrompt\":false,\"showTypingEffect\":false,\"dynamicRequest\":false},{\"topK\":1,\"cfg_scale\":1,\"mirostat_tau\":0,\"mirostat_lr\":1}]}"
