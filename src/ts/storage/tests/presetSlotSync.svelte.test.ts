// @vitest-environment jsdom
// The per-pass slot sync of the active preset (#150) over the real reactive database object: a watcher takes the baseline,
// `syncActivePresetSlot` (what the save loop calls before its snapshot) copies the changed working fields into the slot.
// The save loop itself is covered in globalApi.presetAutosave.svelte.test.ts.
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('../../globalApi.svelte'))

import { DBState } from '../../stores.svelte'
import { appendWorkingSettingsPreset, presetFromWorkingSettings, savedPresetFor, setPreset, type botPreset, type Database, type WorkingPresetSource } from '../database.svelte'
import { setLocked } from '../presetLocks'
import { PRESET_RECORD_FIELDS } from '../store2/fastForward/records'
import { SLOT_SOURCE, resetPresetSlotSyncForTests, slotRefused, syncActivePresetSlot, watchActivePreset, type PresetRecordField, type SlotSyncDeps } from '../presetSlotSync.svelte'
import { presetCommitVerdict } from '../../studio/edit/presetCommitVerdict'

type Plain = Record<string, unknown>

const asDb = (value: Plain): Database => value as unknown as Database
const asWorking = (value: Plain): WorkingPresetSource => value as unknown as WorkingPresetSource

function workingOf(): Plain {
    return {
        apiType: 'a', mainPrompt: 'm0', jailbreak: 'j0', globalNote: 'g0', temperature: 70, top_p: 0.9, top_k: 5,
        maxContext: 4000, maxResponse: 300, aiModel: 'model', subModel: 'sub', ooba: { a: 1 }, presetRegex: [],
        reasoningEffort: 1, thinkingType: 'budget', verbosity: 1,
        doNotChangeSeperateModels: false, doNotChangeFallbackModels: false, disableSeperateParameterChangeOnPresetChange: false,
        presetFieldLocks: [],
    }
}

/** Two presets, the first active. Every slot is what the builder makes of the working settings, except the sampling values. */
function makeDb(): Plain {
    const working = workingOf()
    const first = { ...presetFromWorkingSettings(asWorking(working), 'A', ''), id: 'id-a', temperature: 100 }
    const second = { ...presetFromWorkingSettings(asWorking(working), 'B', ''), id: 'id-b', mainPrompt: 'second' }
    return { ...working, botPresets: [first, second], botPresetsId: 0 }
}

let stopWatcher: (() => void) | null = null

function start(db: Plain = makeDb()): Plain {
    stopWatcher?.()
    resetPresetSlotSyncForTests()
    DBState.db = asDb(db)
    stopWatcher = $effect.root(() => { watchActivePreset() })
    flushSync()
    return DBState.db as unknown as Plain
}

const db = (): Plain => DBState.db as unknown as Plain
const slotOf = (index: number): Plain => (db().botPresets as Plain[])[index]
/** A plain copy, so a later write is visible as a difference. */
const copyOf = (value: unknown): Plain => JSON.parse(JSON.stringify(value)) as Plain

function pass(): void {
    syncActivePresetSlot()
    flushSync()
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    stopWatcher?.()
    stopWatcher = null
    resetPresetSlotSyncForTests()
    vi.restoreAllMocks()
})

describe('copying the changed working fields', () => {
    test('T1 an edit of the active preset reaches its slot, and only its key', () => {
        start()
        const before = copyOf(slotOf(0))
        db().mainPrompt = 'edited'
        pass()
        expect(slotOf(0).mainPrompt).toBe('edited')
        expect({ ...copyOf(slotOf(0)), mainPrompt: before.mainPrompt }).toEqual(before)
        expect(slotOf(1).mainPrompt).toBe('second')
    })

    test('T3 boot: a working setting that differs from the slot when the baseline is taken is not copied', () => {
        const seed = makeDb()
        ;(seed.botPresets as Plain[])[0].mainPrompt = 'stale slot'
        start(seed)
        pass()
        expect(slotOf(0).mainPrompt).toBe('stale slot')
    })

    test('T3 a switch, a replaced database and a deleted active preset re-baseline: nothing is written, then one later edit is copied', () => {
        start()
        // A switch: the working settings take the second slot's values, as setPreset does, and the active index moves.
        db().mainPrompt = 'second'
        db().botPresetsId = 1
        flushSync()
        pass()
        expect(slotOf(0).mainPrompt).toBe('m0')
        expect(slotOf(1).mainPrompt).toBe('second')
        db().jailbreak = 'after switch'
        pass()
        expect(slotOf(1).jailbreak).toBe('after switch')
        expect(slotOf(0).jailbreak).toBe('j0')

        // A replaced database object.
        const replacement = makeDb()
        replacement.mainPrompt = 'working of the other db'
        start(replacement)
        pass()
        expect(slotOf(0).mainPrompt).toBe('m0')
        db().globalNote = 'edit in the other db'
        pass()
        expect(slotOf(0).globalNote).toBe('edit in the other db')

        // The active preset at index 0 is deleted: the second becomes index 0 and active, whose slot is an old shape.
        const list = db().botPresets as Plain[]
        const old = list[1]
        db().botPresets = [old]
        db().botPresetsId = 0
        db().mainPrompt = 'second'
        flushSync()
        pass()
        expect(slotOf(0).id).toBe('id-b')
        expect(slotOf(0).globalNote).toBe('g0')
        db().globalNote = 'edit after delete'
        pass()
        expect(slotOf(0).globalNote).toBe('edit after delete')
    })

    test('T3 a database replaced under the running watcher, with the same active id, re-baselines: nothing is written, then one later edit is copied', () => {
        start()
        const replacement = makeDb()
        replacement.mainPrompt = 'working of the other db'
        DBState.db = asDb(replacement)
        flushSync()
        pass()
        expect(slotOf(0).mainPrompt).toBe('m0')
        db().globalNote = 'edit in the other db'
        pass()
        expect(slotOf(0).globalNote).toBe('edit in the other db')
    })

    test('T3b an edit followed by a reorder in the same window lands at the new index and no other slot changes', () => {
        start()
        const other = copyOf(slotOf(1))
        db().mainPrompt = 'edited before the reorder'
        const list = [...(db().botPresets as Plain[])]
        db().botPresets = [list[1], list[0]]
        db().botPresetsId = 1
        flushSync()
        pass()
        expect(slotOf(1).id).toBe('id-a')
        expect(slotOf(1).mainPrompt).toBe('edited before the reorder')
        expect(copyOf(slotOf(0))).toEqual(other)
    })

    test('T4 an active index of -1 or out of range writes nothing and appends nothing', () => {
        start()
        for (const index of [-1, 5]) {
            db().botPresetsId = index
            flushSync()
            db().mainPrompt = `edit at ${index}`
            const before = copyOf(db().botPresets)
            pass()
            expect(copyOf(db().botPresets)).toEqual(before)
            expect((db().botPresets as Plain[]).length).toBe(2)
        }
    })

    test('T4 a duplicate id writes nothing', () => {
        const seed = makeDb()
        ;(seed.botPresets as Plain[])[1].id = 'id-a'
        start(seed)
        db().mainPrompt = 'edit with a duplicate id'
        const before = copyOf(db().botPresets)
        pass()
        expect(copyOf(db().botPresets)).toEqual(before)
    })

    test('T6 a second pass over the same state writes nothing', () => {
        start()
        db().mainPrompt = 'once'
        pass()
        expect(slotOf(0).mainPrompt).toBe('once')
        const before = copyOf(slotOf(0))
        pass()
        expect(copyOf(slotOf(0))).toEqual(before)
    })

    test('T17 the slot keeps its object identity: the write is in place', () => {
        start()
        const before = slotOf(0)
        db().mainPrompt = 'in place'
        pass()
        expect(slotOf(0)).toBe(before)
        expect((db().botPresets as Plain[])[0]).toBe(before)
    })

    test('T18 a working value set equal to the slot value, then a plugin writing the slot, keeps the plugin value', () => {
        start()
        db().temperature = 100
        pass()
        expect(slotOf(0).temperature).toBe(100)
        slotOf(0).temperature = 55
        pass()
        expect(slotOf(0).temperature).toBe(55)
    })

    test('T11 a consistent peer: the slot already holds the new object value, so the pass writes nothing and keeps its object', () => {
        start()
        db().ooba = { a: 2 }
        slotOf(0).ooba = { a: 2 }
        const held = slotOf(0).ooba
        pass()
        expect(slotOf(0).ooba).toBe(held)
    })
})

describe('field locks', () => {
    test('T5 the lock filter holds on its own: a builder that ignores locks still leaves a locked group in the slot', () => {
        start()
        setLocked(db(), 'sampling', true)
        flushSync()
        db().temperature = 80
        syncActivePresetSlot({
            db: () => DBState.db,
            build: (working, slot) => ({ ...presetFromWorkingSettings(working, slot.name, ''), id: slot.id }),
        })
        expect(slotOf(0).temperature).toBe(100)
    })

    test('T5 row 1 locking then unlocking with no edit leaves the slot value', () => {
        start()
        setLocked(db(), 'sampling', true)
        flushSync()
        pass()
        setLocked(db(), 'sampling', false)
        flushSync()
        pass()
        expect(slotOf(0).temperature).toBe(100)
    })

    test('T5 row 2 an edit while locked is not copied, and unlocking later does not copy it', () => {
        start()
        setLocked(db(), 'sampling', true)
        flushSync()
        db().temperature = 80
        pass()
        expect(slotOf(0).temperature).toBe(100)
        setLocked(db(), 'sampling', false)
        flushSync()
        pass()
        expect(slotOf(0).temperature).toBe(100)
    })

    test('T5 row 3 an edit and the unlock in the same window leave the slot value', () => {
        start()
        setLocked(db(), 'sampling', true)
        flushSync()
        db().temperature = 80
        setLocked(db(), 'sampling', false)
        flushSync()
        pass()
        expect(slotOf(0).temperature).toBe(100)
    })

    test('T5 row 5 an unlocked edit and a relock in the same window is not copied', () => {
        start()
        db().temperature = 85
        setLocked(db(), 'sampling', true)
        flushSync()
        pass()
        expect(slotOf(0).temperature).toBe(100)
    })

    test('T5a row 4 an unlocked edit after the unlock is copied', () => {
        start()
        setLocked(db(), 'sampling', true)
        flushSync()
        setLocked(db(), 'sampling', false)
        flushSync()
        db().temperature = 95
        pass()
        expect(slotOf(0).temperature).toBe(95)
    })

    test('T5a row 6 an unlocked mainPrompt edit copies only mainPrompt, never the locked group', () => {
        start()
        setLocked(db(), 'sampling', true)
        flushSync()
        const before = copyOf(slotOf(0))
        db().mainPrompt = 'only this'
        pass()
        expect({ ...copyOf(slotOf(0)), mainPrompt: before.mainPrompt }).toEqual(before)
        expect(slotOf(0).mainPrompt).toBe('only this')
    })

    test('G1 a lock-group field refused at the baseline, fixed while locked and then unlocked, never overwrites the slot', () => {
        const seed = makeDb()
        seed.disableSeperateParameterChangeOnPresetChange = true
        seed.seperateParameters = { big: 10n }
        ;(seed.botPresets as Plain[])[0].seperateParameters = { kept: true }
        start(seed)
        db().seperateParameters = { fixedWhileLocked: true }
        pass()
        expect(slotOf(0).seperateParameters).toEqual({ kept: true })
        db().disableSeperateParameterChangeOnPresetChange = false
        flushSync()
        pass()
        expect(slotOf(0).seperateParameters).toEqual({ kept: true })
    })
})

// A valid changed value for each working field. Every value is one the builder keeps as it is.
const FIELD_EDITS: Record<PresetRecordField, unknown> = {
    apiType: 'edited', localNetworkMode: true, localNetworkTimeoutSec: 33, mainPrompt: 'edited', jailbreak: 'edited', globalNote: 'edited',
    temperature: 81, maxContext: 1234, maxResponse: 321, frequencyPenalty: 0.3, PresensePenalty: 0.4, formatingOrder: ['main', 'jailbreak'],
    aiModel: 'edited', subModel: 'edited', currentPluginProvider: 'edited', textgenWebUIStreamURL: 'edited', textgenWebUIBlockingURL: 'edited',
    promptPreprocess: true, bias: [['x', 1]], koboldURL: 'edited', proxyConnectionId: 'edited', ooba: { edited: true }, ainconfig: { edited: true },
    openrouterRequestModel: 'edited', openrouterRequestModelName: 'edited', proxyRequestModel: 'edited', NAIsettings: { edited: true }, autoSuggestPrompt: 'edited',
    autoSuggestPrefix: 'edited', autoSuggestClean: true,
    promptTemplate: [{ type: 'plain', type2: 'main', text: 'edited', role: 'user' }], NAIadventure: true, NAIappendName: true,
    localStopStrings: ['edited'], customProxyRequestModel: 'edited', reverseProxyOobaArgs: { edited: true }, top_p: 0.5,
    promptSettings: { edited: true }, repetition_penalty: 1.2, min_p: 0.2, top_a: 0.2, openrouterProvider: { edited: true },
    useInstructPrompt: true, customPromptTemplateToggle: 'edited', templateDefaultVariables: 'edited', moduleIntergration: 'edited',
    top_k: 7, instructChatTemplate: 'edited', JinjaTemplate: 'edited', jsonSchemaEnabled: true, jsonSchema: 'edited',
    strictJsonSchema: false, extractJson: 'edited', groupOtherBotRole: 'assistant', groupTemplate: 'edited', seperateParametersEnabled: true,
    customAPIFormat: 3, systemContentReplacement: 'edited', systemRoleReplacement: 'assistant', customFlags: [1], enableCustomFlags: true,
    presetRegex: [{ comment: 'edited', in: 'a', out: 'b', type: 'editinput' }], reasoningEffort: 2, thinkingTokens: 77, thinkingType: 'adaptive',
    deepseekThinkingType: 'on', adaptiveThinkingEffort: 'low', deepseekReasoningEffort: 'max', outputImageModal: true,
    seperateModelsForAxModels: true, seperateModels: { edited: 'x' }, fallbackModels: { edited: true }, fallbackWhenBlankResponse: true,
    seperateParameters: { edited: true }, modelTools: ['edited'], verbosity: 2, dynamicOutput: { edited: true },
}

describe('what a field edit reaches', () => {
    test('T5b every preset record field reaches its slot key on the next pass', () => {
        for (const field of PRESET_RECORD_FIELDS) {
            start()
            const slotKey = [...SLOT_SOURCE].find(([, source]) => source === field)?.[0]
            expect(slotKey, `a slot key for ${field}`).toBeDefined()
            if (slotKey === undefined) {
                continue
            }
            const before = copyOf(slotOf(0))
            db()[field] = FIELD_EDITS[field]
            pass()
            const expected = copyOf(savedPresetFor(asWorking({ ...copyOf(db()), [field]: FIELD_EDITS[field] }), before as unknown as botPreset))
            expect(copyOf(slotOf(0))[slotKey], field).toEqual(expected[slotKey])
            expect(copyOf(slotOf(0))[slotKey], `${field} changed the slot`).not.toEqual(before[slotKey])
            stopWatcher?.()
        }
    })

    test('T16 SLOT_SOURCE matches the builder: one source per key, one key per source, and a field changes only its key', () => {
        const working = asWorking(workingOf())
        const base = presetFromWorkingSettings(working, 'n', 'i') as unknown as Plain
        const excluded = new Set(['name', 'image', 'openAIKey', 'proxyKey', 'forceReplaceUrl'])
        const built = Object.keys(base).filter((key) => !excluded.has(key))
        expect([...SLOT_SOURCE.keys()].sort()).toEqual(built.sort())
        expect(new Set(SLOT_SOURCE.values()).size).toBe(SLOT_SOURCE.size)
        expect([...SLOT_SOURCE.values()].sort()).toEqual([...PRESET_RECORD_FIELDS].sort())
        for (const field of PRESET_RECORD_FIELDS) {
            const edited = presetFromWorkingSettings(asWorking({ ...workingOf(), [field]: FIELD_EDITS[field] }), 'n', 'i') as unknown as Plain
            const changedKeys = built.filter((key) => JSON.stringify(edited[key]) !== JSON.stringify(base[key]))
            const owner = [...SLOT_SOURCE].filter(([, source]) => source === field).map(([key]) => key)
            expect(changedKeys, field).toEqual(owner)
        }
    })
})

describe('refused values', () => {
    test('T7 a bigint in ooba after the baseline: only the edited key is copied, the slot keeps its ooba, and the commit verdict is unsavable', () => {
        start()
        db().ooba = 10n
        db().mainPrompt = 'edited'
        const ooba = copyOf(slotOf(0)).ooba
        pass()
        expect(slotOf(0).mainPrompt).toBe('edited')
        expect(copyOf(slotOf(0)).ooba).toEqual(ooba)
        expect(presetCommitVerdict('id-a', { isItemUnsavable: (scope, key) => scope === 'settings' && key === 'ooba', presetLive: () => true, slotRefused })).toBe('unsavable')
        db().ooba = { fixed: true }
        pass()
        expect(copyOf(slotOf(0)).ooba).toEqual({ fixed: true })
    })

    test('T7b a bigint in ooba before the baseline: the same, and fixing it copies it at the next pass', () => {
        const seed = makeDb()
        seed.ooba = 10n
        start(seed)
        const ooba = copyOf(slotOf(0)).ooba
        db().mainPrompt = 'edited'
        pass()
        expect(slotOf(0).mainPrompt).toBe('edited')
        expect(copyOf(slotOf(0)).ooba).toEqual(ooba)
        db().ooba = { fixed: true }
        pass()
        expect(copyOf(slotOf(0)).ooba).toEqual({ fixed: true })
    })

    test('T7c a builder that throws leaves the slot alone and refuses it for the verdict; a clean pass clears it', () => {
        start()
        const before = copyOf(slotOf(0))
        db().mainPrompt = 'edited'
        const failing: SlotSyncDeps = { db: () => DBState.db, build: () => { throw new Error('builder') } }
        syncActivePresetSlot(failing)
        expect(copyOf(slotOf(0))).toEqual(before)
        expect(slotRefused('id-a')).toBe(true)
        expect(presetCommitVerdict('id-a', { isItemUnsavable: () => false, presetLive: () => true, slotRefused })).toBe('unsavable')
        pass()
        expect(slotRefused('id-a')).toBe(false)
        expect(slotOf(0).mainPrompt).toBe('edited')
    })

    test('T8 a throwing getter and a revoked proxy nested in a field never throw from the watcher or the sync', () => {
        const seed = makeDb()
        Object.defineProperty(seed, 'bias', { get() { throw new Error('getter') }, enumerable: true, configurable: true })
        start(seed)
        expect(() => pass()).not.toThrow()
        const revocable = Proxy.revocable({}, {})
        revocable.revoke()
        db().ainconfig = { inner: revocable.proxy }
        db().mainPrompt = 'edited'
        expect(() => pass()).not.toThrow()
        expect(slotOf(0).mainPrompt).toBe('edited')
        db().botPresetsId = 1
        expect(() => flushSync()).not.toThrow()
    })
})

describe('R-D1: a working container edit after a new preset reaches that preset through the sync', () => {
    test.each(['openrouterProvider', 'formatingOrder'])('R-D1 %s', (field) => {
        const seed = makeDb()
        Object.assign((seed.botPresets as Plain[])[0], {
            openrouterProvider: { order: ['o1'], only: [], ignore: [] },
            formatingOrder: ['main', 'chats'],
            NAISettings: { cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 },
        })
        start(seed)
        // The slot is read through the root, so the working settings and the appended preset are built from the live proxies.
        setPreset(DBState.db, slotOf(0) as unknown as botPreset)
        appendWorkingSettingsPreset(DBState.db)
        flushSync()
        pass()
        const slotZero = copyOf(slotOf(0))
        const container = db()[field]
        if (field === 'openrouterProvider') {
            (container as { order: string[] }).order.push('x')
        } else {
            (container as string[]).push('x')
        }
        expect(syncActivePresetSlot()).toBe(true)
        expect(copyOf(slotOf(0))).toEqual(slotZero)
        expect(JSON.stringify(slotOf(2)[field])).toContain('"x"')
    })
})

describe('a slot that lacks the NAI fills the loader puts into the working copy', () => {
    test('T4 an edit of another NAI key copies only that key into the slot', () => {
        const seed = makeDb()
        seed.NAIsettings = { topK: 3, cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 }
        ;(seed.botPresets as Plain[])[0].NAISettings = { topK: 3 }
        start(seed)
        ;(db().NAIsettings as Plain).topK = 4
        pass()
        expect(copyOf(slotOf(0).NAISettings)).toEqual({ topK: 4 })
    })
})
