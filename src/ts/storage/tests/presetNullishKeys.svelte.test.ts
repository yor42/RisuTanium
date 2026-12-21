// @vitest-environment jsdom
// A preset slot that lacks a key (or holds it as null) keeps that state across a switch away or a save while the working
// value is the fill the page puts in for it: `savedPresetFor` undoes the fills `setPreset` and the builder add, so an
// unedited preset is not rewritten with keys it never had, and an edit still is stored. The reproducers run the real
// `$state` database through `changeToPreset`; the table pins compare the exported fills with what `setPreset` and the
// builder actually produce, from two probes that differ in every field.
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
    appendWorkingSettingsPreset, changeToPreset, PRESET_NESTED_FILLS, PRESET_NULLISH_FILLS, presetFromWorkingSettings,
    saveCurrentPreset, savedPresetFor, setPreset, type Database, type StoredDatabase, type WorkingPresetSource, type botPreset,
} from '../database.svelte'
import { PRESET_RECORD_FIELDS } from '../store2/fastForward/records'
import { sameJsonValue } from '../store2/codec/normalize'
import { seedPresetDb, presetNamed } from '../../studio/edit/tests/presetFixture.test-helpers'
import { upstreamSaveCurrentPreset } from '../../drive/tests/upstreamPresetMirror'

type Plain = Record<string, unknown>

const asDb = (value: Plain): Database => value as unknown as Database
const asWorking = (value: Plain): WorkingPresetSource => value as unknown as WorkingPresetSource
const asSlot = (value: Plain): botPreset => value as unknown as botPreset
const snap = (value: unknown): Plain => JSON.parse(JSON.stringify(value)) as Plain
const clone = <T>(value: T): T => structuredClone(value)
const has = (value: object, key: string): boolean => Object.hasOwn(value, key)
const omit = (value: Plain, keys: string[]): Plain => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)))

/**
 * A working record holding a non-nullish value for every field of the preset record, differing between probes 1 and 2
 * in every field: the booleans flip, the numbers and strings carry the probe number.
 */
function probe(n: 1 | 2): Plain {
    const flag = n === 1
    return {
        apiType: `api${n}`, localNetworkMode: `net${n}`, localNetworkTimeoutSec: 10 + n, mainPrompt: `main${n}`,
        jailbreak: `jb${n}`, globalNote: `note${n}`, temperature: 0.2 + n / 10, maxContext: 1000 + n, maxResponse: 100 + n,
        frequencyPenalty: 0.3 + n / 10, PresensePenalty: 0.4 + n / 10, formatingOrder: [`order${n}`], aiModel: `model${n}`,
        subModel: `sub${n}`, currentPluginProvider: `plugin${n}`, textgenWebUIStreamURL: `stream${n}`,
        textgenWebUIBlockingURL: `block${n}`, promptPreprocess: flag, bias: [[`bias${n}`, n]], koboldURL: `kobold${n}`,
        proxyConnectionId: `p${n}`, ooba: { n }, ainconfig: { n }, openrouterRequestModel: `or${n}`, openrouterRequestModelName: `Or${n}`, proxyRequestModel: `px${n}`,
        NAIsettings: { topK: 3, cfg_scale: 1 + n, mirostat_tau: n, mirostat_lr: 2 + n },
        autoSuggestPrompt: `suggest${n}`, autoSuggestPrefix: `prefix${n}`, autoSuggestClean: flag,
        promptTemplate: [{ type: 'plain', type2: 'main', text: `t${n}`, role: 'system' }],
        NAIadventure: flag, NAIappendName: flag, localStopStrings: [`stop${n}`], customProxyRequestModel: `custom${n}`,
        reverseProxyOobaArgs: { mode: `mode${n}` },
        top_p: 0.25 + n / 10, promptSettings: { assistantPrefill: `pre${n}`, postEndInnerFormat: `post${n}`, sendChatAsSystem: flag, sendName: flag, utilOverride: flag, maxThoughtTagDepth: 5 + n },
        repetition_penalty: 1.1 + n / 10, min_p: 0.05 + n / 100, top_a: 0.06 + n / 100,
        openrouterProvider: { order: [`o${n}`], only: [], ignore: [] }, useInstructPrompt: flag,
        customPromptTemplateToggle: `toggle${n}`, templateDefaultVariables: `vars${n}`, moduleIntergration: `mod${n}`, top_k: 40 + n,
        instructChatTemplate: `instruct${n}`, JinjaTemplate: `jinja${n}`, jsonSchemaEnabled: flag, jsonSchema: `schema${n}`,
        strictJsonSchema: !flag, extractJson: `extract${n}`, groupOtherBotRole: `role${n}`, groupTemplate: `group${n}`,
        seperateParametersEnabled: flag, customAPIFormat: 3 + n, systemContentReplacement: `sys${n}`, systemRoleReplacement: `role${n}`,
        customFlags: [n], enableCustomFlags: flag, presetRegex: [{ in: `in${n}`, out: `out${n}`, type: 'editprocess' }],
        reasoningEffort: n, thinkingTokens: 500 + n, thinkingType: `think${n}`, deepseekThinkingType: `ds${n}`,
        adaptiveThinkingEffort: `adaptive${n}`, deepseekReasoningEffort: `dsr${n}`, outputImageModal: flag,
        seperateModelsForAxModels: flag, seperateModels: { memory: `m${n}`, emotion: `e${n}`, translate: `t${n}`, otherAx: `o${n}` },
        fallbackModels: { memory: [`m${n}`], emotion: [], translate: [], otherAx: [], model: [] }, fallbackWhenBlankResponse: flag,
        seperateParameters: { memory: { n }, emotion: {}, translate: {}, otherAx: {}, overrides: {} },
        modelTools: [`tool${n}`], verbosity: 2 + n, dynamicOutput: { n },
        doNotChangeSeperateModels: false, doNotChangeFallbackModels: false, disableSeperateParameterChangeOnPresetChange: false,
        presetFieldLocks: [],
    }
}

/** The working record of probe 1 as a stored fork preset: what `presetFromWorkingSettings` makes of it. */
function fullPreset(name = 'Full'): Plain {
    return snap(presetFromWorkingSettings(asWorking(probe(1)), name, ''))
}

/** What upstream stores for a working record: its own `saveCurrentPreset` literal, round-tripped through JSON. */
function upstreamSlot(overrides: Plain = {}): Plain {
    const working: Plain = {
        ...probe(1), proxyKey: '', forceReplaceUrl: '', openAIKey: '',
        NAIsettings: { topK: 3, cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 },
        botPresets: [{ name: 'Upstream' }], botPresetsId: 0, ...overrides,
    }
    upstreamSaveCurrentPreset(working as unknown as StoredDatabase)
    return snap((working.botPresets as Plain[])[0])
}

const slotOf = (index: number): Plain => (DBState.db.botPresets as unknown as Plain[])[index]
const working = (): Plain => DBState.db as unknown as Plain

/** Page database holding a plain first preset and `slot` as the second; the first is active. */
function seedWith(slot: Plain): Plain {
    seedPresetDb([presetNamed('A'), asSlot(slot)], 0)
    return snap(slotOf(1))
}

/** Switch into slot 1, optionally edit the working settings, switch away: the save writes the working copy into slot 1. */
function switchInAndOut(edit?: () => void): void {
    changeToPreset(1)
    edit?.()
    changeToPreset(0)
}

const NAI_KEYS = ['cfg_scale', 'mirostat_tau', 'mirostat_lr']
const FILL_KEYS = Object.keys(PRESET_NULLISH_FILLS)

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('an upstream-produced preset survives an unedited switch', () => {
    function upstreamNaiSlot(): Plain {
        const slot = upstreamSlot()
        const nai = slot.NAISettings as Plain
        for (const key of NAI_KEYS) {
            delete nai[key]
        }
        return slot
    }

    test('T1 the NAI keys and proxyConnectionId are not added, and only the carried openrouterRequestModelName changes', () => {
        const seed = seedWith(upstreamNaiSlot())
        switchInAndOut()
        const after = snap(slotOf(1))
        expect(after.NAISettings).toEqual(seed.NAISettings)
        expect(has(after, 'proxyConnectionId')).toBe(false)
        // The OpenRouter model name is a carried key like the two auto-suggest keys: the preset model differs from the
        // working one and the slot has no name, so the switch writes the cleared name.
        expect(after.openrouterRequestModelName).toBe('')
        expect(omit(after, ['autoSuggestPrefix', 'autoSuggestClean', 'openrouterRequestModelName'])).toEqual(seed)
    })

    test('T1(ii) an edited OpenRouter model name is stored on the switch away', () => {
        seedWith(upstreamNaiSlot())
        changeToPreset(1)
        DBState.db.openrouterRequestModelName = 'Carried'
        changeToPreset(0)
        expect(slotOf(1).openrouterRequestModelName).toBe('Carried')
    })

    test('T1(iv) the keys the producer omits are written once the working copy holds them (carried, ruled residual)', () => {
        seedWith(upstreamNaiSlot())
        switchInAndOut(() => {
            DBState.db.autoSuggestPrefix = ''
            DBState.db.autoSuggestClean = true
        })
        expect(slotOf(1).autoSuggestPrefix).toBe('')
        expect(slotOf(1).autoSuggestClean).toBe(true)
    })

    test('T2 an edit of another NAI key is stored and the untouched fills stay absent', () => {
        seedWith(upstreamNaiSlot())
        switchInAndOut(() => { DBState.db.NAIsettings.topK = 7 })
        const nai = snap(slotOf(1).NAISettings)
        expect(nai.topK).toBe(7)
        for (const key of NAI_KEYS) {
            expect(has(nai, key)).toBe(false)
        }
    })

    test('T3 a changed fill key is stored, the other fills stay absent', () => {
        seedWith(upstreamNaiSlot())
        switchInAndOut(() => { DBState.db.NAIsettings.cfg_scale = 2 })
        const nai = snap(slotOf(1).NAISettings)
        expect(nai.cfg_scale).toBe(2)
        expect(has(nai, 'mirostat_tau')).toBe(false)
        expect(has(nai, 'mirostat_lr')).toBe(false)
    })

    test('T15 the save never writes into the working container or the slot container it replaces', () => {
        seedWith(upstreamNaiSlot())
        changeToPreset(1)
        const replaced = slotOf(1).NAISettings
        const replacedBefore = snap(replaced)
        DBState.db.NAIsettings.topK = 7
        saveCurrentPreset()
        expect(NAI_KEYS.every((key) => has(snap(DBState.db.NAIsettings), key))).toBe(true)
        expect(snap(replaced)).toEqual(replacedBefore)
    })
})

describe('every table key survives a switch in and out', () => {
    test.each(FILL_KEYS)('T5 %s absent in the slot stays absent', (key) => {
        const slot = fullPreset()
        delete slot[key]
        const seed = seedWith(slot)
        switchInAndOut()
        expect(snap(slotOf(1))).toEqual(seed)
    })

    test('T5 the table is not empty', () => {
        expect(FILL_KEYS.length).toBeGreaterThan(30)
    })

    test.each(['promptSettings', 'reverseProxyOobaArgs', 'seperateModels', 'promptTemplate', 'thinkingTokens', 'dynamicOutput'])('T6 %s null in an upstream-produced slot stays null', (key) => {
        const slot = upstreamSlot({
            doNotChangeSeperateModels: true, promptSettings: undefined, reverseProxyOobaArgs: undefined,
            promptTemplate: undefined, thinkingTokens: undefined, dynamicOutput: undefined,
        })
        expect(slot[key]).toBeNull()
        seedWith(slot)
        expect(DBState.db.doNotChangeSeperateModels).toBeUndefined()
        switchInAndOut()
        expect(has(slotOf(1), key)).toBe(true)
        expect(slotOf(1)[key]).toBeNull()
    })

    test('T7 a promptSettings object lacking maxThoughtTagDepth does not gain it', () => {
        const slot = fullPreset()
        slot.promptSettings = { assistantPrefill: 'x', postEndInnerFormat: '', sendChatAsSystem: true, sendName: false, utilOverride: false }
        const seed = seedWith(slot)
        switchInAndOut()
        expect(snap(slotOf(1))).toEqual(seed)
    })

    test('T8 an empty openrouterProvider the working copy holds is not written to a slot without one', () => {
        const slot = fullPreset()
        delete slot.openrouterProvider
        seedWith(slot)
        switchInAndOut(() => { DBState.db.openrouterProvider = { order: [], only: [], ignore: [] } })
        expect(has(slotOf(1), 'openrouterProvider')).toBe(false)
    })

    test('T8 a filled openrouterProvider is stored', () => {
        const slot = fullPreset()
        delete slot.openrouterProvider
        seedWith(slot)
        switchInAndOut(() => { DBState.db.openrouterProvider = { order: ['x'], only: [], ignore: [] } })
        expect(snap(slotOf(1)).openrouterProvider).toEqual({ order: ['x'], only: [], ignore: [] })
    })
})

describe('a key the slot holds keeps receiving edits', () => {
    test('T9 top_p back to the fill is stored when the slot holds a value', () => {
        const slot = fullPreset()
        slot.top_p = 0.5
        seedWith(slot)
        switchInAndOut(() => { DBState.db.top_p = 1 })
        expect(slotOf(1).top_p).toBe(1)
    })

    test('T9 cfg_scale back to the fill is stored when the slot holds a value', () => {
        const slot = fullPreset()
        slot.NAISettings = { topK: 3, cfg_scale: 2, mirostat_tau: 0, mirostat_lr: 1 }
        seedWith(slot)
        switchInAndOut(() => { DBState.db.NAIsettings.cfg_scale = 1 })
        expect(snap(slotOf(1).NAISettings)).toEqual({ topK: 3, cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 })
    })
})

describe('locked groups behave as before', () => {
    test('T10 a locked sampling group leaves a slot without top_p as it was', () => {
        const slot = fullPreset()
        delete slot.top_p
        seedWith(slot)
        DBState.db.presetFieldLocks = ['sampling']
        switchInAndOut(() => { DBState.db.top_p = 0.8 })
        expect(has(slotOf(1), 'top_p')).toBe(false)
    })

    test('T10 an unlocked group stores the edited value', () => {
        const slot = fullPreset()
        delete slot.top_p
        seedWith(slot)
        switchInAndOut(() => { DBState.db.top_p = 0.8 })
        expect(slotOf(1).top_p).toBe(0.8)
    })
})

describe('a new preset holds every key', () => {
    test('T12 the appended preset has an own key for every table key and proxyConnectionId', () => {
        const db = { ...probe(1), botPresets: [], botPresetsId: 0 }
        appendWorkingSettingsPreset(asDb(db))
        const appended = (db.botPresets as Plain[])[0]
        for (const key of [...FILL_KEYS, 'proxyConnectionId']) {
            expect(has(appended, key)).toBe(true)
        }
    })
})

/** The preset the builder makes after `setPreset` applied `slot` to a copy of probe `n`. */
function rebuilt(n: 1 | 2, slot: Plain): Plain {
    const db = setPreset(asDb(clone(probe(n))), asSlot(slot))
    return snap(presetFromWorkingSettings(db as unknown as WorkingPresetSource, 'n', ''))
}

describe('the tables equal what setPreset and the builder produce', () => {
    test('probes differ in every field of the preset record and are non-nullish', () => {
        const [one, two] = [probe(1), probe(2)]
        for (const field of PRESET_RECORD_FIELDS) {
            expect(one[field], field).not.toBeUndefined()
            expect(one[field], field).not.toBeNull()
            expect(two[field], field).not.toBeNull()
            expect(sameJsonValue(one[field], two[field]), field).toBe(false)
        }
    })

    test('T13(a) an empty slot: the table is exactly the constants the builder emits', () => {
        const [first, second] = [rebuilt(1, {}), rebuilt(2, {})]
        const expected = Object.keys(first).filter((key) => key !== 'name' && key !== 'image'
            && first[key] !== undefined && sameJsonValue(first[key], second[key]))
        expect([...FILL_KEYS].sort()).toEqual([...new Set([...expected, 'openrouterProvider'])].sort())
        for (const key of FILL_KEYS) {
            if (key !== 'openrouterProvider') {
                expect(PRESET_NULLISH_FILLS[key as keyof botPreset], key).toEqual(first[key])
            }
        }
    })

    test('T13(b) a null slot: every row is the constant, and every other constant is a pass-through null or the empty proxy reference', () => {
        const nullSlot: Plain = Object.fromEntries(Object.keys(presetFromWorkingSettings(asWorking(probe(1)), 'n', '')).map((key) => [key, null]))
        const [first, second] = [rebuilt(1, nullSlot), rebuilt(2, nullSlot)]
        for (const key of FILL_KEYS) {
            if (key !== 'openrouterProvider') {
                expect(PRESET_NULLISH_FILLS[key as keyof botPreset], key).toEqual(first[key])
                expect(PRESET_NULLISH_FILLS[key as keyof botPreset], key).toEqual(second[key])
            }
        }
        for (const key of Object.keys(first)) {
            if (['name', 'image', 'openrouterProvider'].includes(key) || FILL_KEYS.includes(key)) {
                continue
            }
            if (first[key] !== undefined && sameJsonValue(first[key], second[key])) {
                expect(key === 'proxyConnectionId' ? first[key] === '' : first[key] === null, key).toBe(true)
            }
        }
    })

    test('T14 setPreset fills the nested containers with exactly the nested table', () => {
        const db = setPreset(asDb(clone(probe(1))), asSlot({ NAISettings: {}, promptSettings: {} }))
        expect(snap(db.NAIsettings)).toEqual(PRESET_NESTED_FILLS.NAISettings)
        expect(snap(db.promptSettings)).toEqual({ maxThoughtTagDepth: -1 })
        expect(PRESET_NESTED_FILLS.promptSettings).toEqual({ maxThoughtTagDepth: -1 })
    })
})

describe('proxyConnectionId is dropped only when the slot reloads the empty reference', () => {
    const SHAPES: Plain[] = [
        {}, { proxyKey: '' }, { proxyKey: null, forceReplaceUrl: null }, { proxyKey: '', forceReplaceUrl: '' },
        { proxyKey: 'k', forceReplaceUrl: '' }, { proxyConnectionId: null, proxyKey: '', forceReplaceUrl: '' },
    ]

    test.each(SHAPES.map((shape) => [JSON.stringify(shape), shape] as const))('T17 slot %s', (_label, shape) => {
        const loadsEmpty = [1, 2].every((n) => setPreset(asDb(clone(probe(n as 1 | 2))), asSlot({ ...shape })).proxyConnectionId === '')
        const saved = savedPresetFor(asWorking({ ...probe(1), proxyConnectionId: '' }), asSlot({ name: 'S', ...shape }))
        const strips = saved.proxyConnectionId === undefined || saved.proxyConnectionId === null
        expect(strips).toBe(loadsEmpty)
        if (strips && shape.proxyConnectionId === null) {
            expect(saved.proxyConnectionId).toBeNull()
        }
    })

    test('T20 a slot with no pair keeps the carried reference, including the empty one', () => {
        const slot = asSlot({ name: 'S' })
        expect(savedPresetFor(asWorking({ ...probe(1), proxyConnectionId: 'conn-1' }), slot).proxyConnectionId).toBe('conn-1')
        const emptied = savedPresetFor(asWorking({ ...probe(1), proxyConnectionId: '' }), slot)
        expect(has(emptied, 'proxyConnectionId')).toBe(true)
        expect(emptied.proxyConnectionId).toBe('')
    })

    test('T21 a slot owning the empty pair keeps a connection the user picked', () => {
        const saved = savedPresetFor(asWorking({ ...probe(1), proxyConnectionId: 'conn-1' }), asSlot({ name: 'S', proxyKey: '', forceReplaceUrl: '' }))
        expect(saved.proxyConnectionId).toBe('conn-1')
    })
})

describe('containers a slot lacks are saved whole', () => {
    test.each([['absent', undefined], ['null', null]])('T18 a slot whose NAISettings is %s saves the carried container with its fills', (_label, value) => {
        const slot = fullPreset()
        if (value === undefined) {
            delete slot.NAISettings
        }
        else {
            slot.NAISettings = value
        }
        seedWith(slot)
        Reflect.set(DBState.db, 'NAIsettings', { topK: 3, cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 })
        switchInAndOut()
        expect(snap(slotOf(1).NAISettings)).toEqual({ topK: 3, cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 })
    })
})

describe('a working value that is not JSON never makes the save throw', () => {
    test('T19 a bigint top_p is saved as it is', () => {
        const saved = savedPresetFor(asWorking({ ...probe(1), top_p: 1n }), asSlot({ name: 'S' }))
        expect(saved.top_p).toBe(1n)
    })

    test('T19 a bigint nested fill is saved as it is', () => {
        const saved = savedPresetFor(asWorking({ ...probe(1), NAIsettings: { topK: 3, cfg_scale: 1n } }), asSlot({ name: 'S', NAISettings: {} }))
        expect((saved.NAISettings as unknown as Plain).cfg_scale).toBe(1n)
    })
})
