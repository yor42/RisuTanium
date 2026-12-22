// Closure of the Ooba rows (#706 stage c): the rows the shared module defines, the preset paths of the adapter table, the
// registry rows and the session row are one set; the module's literals equal what the working settings default to; a
// stored key with no row is on a named allowlist. Compatibility guards over the new module: a row without a path, a path
// without a row, a literal that drifts from `defaultOoba` or a key left without a row or a reason fails here.
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

import { defaultOoba } from 'src/ts/storage/database.svelte'
import { OOBA_ARG_MODE_ROW, OOBA_ARG_ROWS, OOBA_LEAF_ROWS, showsLocalStopStrings } from 'src/ts/setting/oobaBlocks'
import { modelTakesStopStrings } from '../presetLists'
import { FIELD_SPECS } from 'src/ts/studio/history/fieldRegistry'
import { SESSION_OWNER_KINDS } from 'src/ts/studio/history/sessionKinds'
import { PRESET_706C_BOOLEAN_PATHS, PRESET_706C_NUMBER_PATHS, PRESET_706C_PATHS, PRESET_706F_PATHS, PRESET_707A_PATHS, PRESET_2548_PATHS } from 'src/ts/studio/history/tests/presetPaths.test-helpers'
import { PRESET_FIELDS, type PresetPath } from '../presetFields'

const tablePaths = (slot: 'ooba' | 'reverseProxyOobaArgs'): PresetPath[] => (Object.keys(PRESET_FIELDS) as PresetPath[]).filter((path) => PRESET_FIELDS[path].slot === slot)

describe('C-c2: the module rows, the adapter table, the registry and the session row are one set', () => {
    test('every Ooba parameter row has exactly one path, and every ooba table path has a row', () => {
        const paths = OOBA_LEAF_ROWS.map((row) => {
            const found = tablePaths('ooba').filter((path) => PRESET_FIELDS[path].key === row.key && PRESET_FIELDS[path].subContainer === ('subContainer' in row ? row.subContainer : undefined))
            expect(found, row.key).toHaveLength(1)
            return found[0]
        })
        expect(new Set(paths).size).toBe(12)
        expect([...paths].sort()).toEqual(tablePaths('ooba').sort())
    })

    test('every argument row and the mode have exactly one path, and every args table path has one', () => {
        const rowKeys = [OOBA_ARG_MODE_ROW.key, ...OOBA_ARG_ROWS.map((row) => row.key)] as string[]
        const tableKeys = tablePaths('reverseProxyOobaArgs').map((path) => PRESET_FIELDS[path].key as string)
        expect(rowKeys).toHaveLength(42)
        expect(new Set(rowKeys).size).toBe(42)
        expect([...tableKeys].sort()).toEqual([...rowKeys].sort())
    })

    test('the table, the registry and the session row hold the same 54 paths, in the same order', () => {
        const stage = [...tablePaths('ooba'), ...tablePaths('reverseProxyOobaArgs')]
        expect(stage).toHaveLength(54)
        expect(stage).toEqual([...PRESET_706C_PATHS].filter((path) => stage.includes(path)).sort((a, b) => PRESET_706C_PATHS.indexOf(a) - PRESET_706C_PATHS.indexOf(b)))
        // The 54 stage c paths sit before the 24 stage d paths at the end.
        const sessionAfter = PRESET_706F_PATHS.length + PRESET_707A_PATHS.length + PRESET_2548_PATHS.length
        const sessionWindow = SESSION_OWNER_KINDS.preset.setPaths.slice(-80 - sessionAfter, -26 - sessionAfter)
        expect(sessionWindow).toEqual([...PRESET_706C_PATHS])
        // Non-preset rows may follow the stage f rows in the registry; count the window from the last stage f path.
        const registryKeys = Object.keys(FIELD_SPECS)
        const registryAfter = registryKeys.length - 1 - registryKeys.indexOf(PRESET_706F_PATHS[PRESET_706F_PATHS.length - 1]) + PRESET_706F_PATHS.length
        const registryWindow = registryKeys.slice(-80 - registryAfter, -26 - registryAfter)
        expect(registryWindow).toEqual([...PRESET_706C_PATHS])
    })

    test('the kind of each path is the module row\'s: the registry value, the number range and the options', () => {
        for (const row of OOBA_LEAF_ROWS) {
            const path = tablePaths('ooba').find((each) => PRESET_FIELDS[each].key === row.key && PRESET_FIELDS[each].subContainer === ('subContainer' in row ? row.subContainer : undefined)) as PresetPath
            const spec = PRESET_FIELDS[path]
            expect(spec.value, path).toBe(row.kind === 'slider' ? 'number' : 'bool')
            expect(FIELD_SPECS[path].value, path).toBe(spec.value)
            expect(spec.range, path).toEqual(row.kind === 'slider' ? { min: row.min, max: row.max } : undefined)
            expect(spec.absent, path).toBe('keeps')
        }
        for (const row of OOBA_ARG_ROWS) {
            const path = tablePaths('reverseProxyOobaArgs').find((each) => PRESET_FIELDS[each].key === row.key) as PresetPath
            const spec = PRESET_FIELDS[path]
            expect(spec.value, path).toBe(row.kind)
            expect(FIELD_SPECS[path].value, path).toBe(row.kind)
            expect(spec.absent, path).toBe('notSet')
            expect(spec.workingDefault, `${path} has no working default`).toBeUndefined()
        }
        const mode = PRESET_FIELDS.presetOobaArgsMode
        expect(mode.options).toEqual(['instruct', 'chat', 'chat-instruct'])
        expect(mode.absent).toEqual({ default: 'instruct' })
    })

    test('the kind counts: 28 number paths, 12 booleans, 14 texts', () => {
        const kinds = (kind: string): PresetPath[] => PRESET_706C_PATHS.filter((path) => FIELD_SPECS[path].value === kind)
        expect(kinds('number')).toEqual([...PRESET_706C_NUMBER_PATHS])
        expect(kinds('bool')).toEqual([...PRESET_706C_BOOLEAN_PATHS])
        expect(kinds('text')).toHaveLength(14)
    })

    test('every registry row keeps foreign readings and is session-only', () => {
        for (const path of PRESET_706C_PATHS) {
            expect(FIELD_SPECS[path].keepForeign, path).toBe(true)
            expect(FIELD_SPECS[path].holders, path).toEqual([])
            expect(FIELD_SPECS[path].editWhenAbsent, path).toBe(true)
        }
    })
})

describe('C-c2: the stop-string rule delegates to the shared module', () => {
    test('modelTakesStopStrings agrees with showsLocalStopStrings and includes ooba', () => {
        expect(modelTakesStopStrings('ooba')).toBe(true)
        for (const model of ['ooba', 'kobold', 'gpt35', 'custom', '']) {
            expect(modelTakesStopStrings(model), model).toBe(showsLocalStopStrings(model))
        }
    })
})

describe('C-c2: the module literals equal the working defaults', () => {
    test('every parameter row\'s working default is defaultOoba\'s value and lies inside its slider range', () => {
        for (const row of OOBA_LEAF_ROWS) {
            const expected = row.key === 'useName' ? defaultOoba.formating.useName : defaultOoba[row.key]
            expect(row.workingDefault, row.key).toBe(expected)
            const path = tablePaths('ooba').find((each) => PRESET_FIELDS[each].key === row.key) as PresetPath
            expect(PRESET_FIELDS[path].workingDefault, path).toBe(expected)
            if (row.kind === 'slider') {
                expect(row.workingDefault, row.key).toBeGreaterThanOrEqual(row.min)
                expect(row.workingDefault, row.key).toBeLessThanOrEqual(row.max)
            }
        }
    })
})

describe('C-c2: a stored key with no row is on a named allowlist (the no-editor rule)', () => {
    const OOBA_NO_EDITOR = ['max_new_tokens', 'temperature', 'encoder_repetition_penalty', 'min_length', 'num_beams', 'penalty_alpha', 'early_stopping', 'seed', 'truncation_length', 'tfs', 'epsilon_cutoff', 'eta_cutoff']
    const FORMATING_NO_EDITOR = ['header', 'systemPrefix', 'userPrefix', 'assistantPrefix', 'seperator']

    test('the keys of the default ooba are the rows, the allowlist and the formating container', () => {
        const rowKeys = OOBA_LEAF_ROWS.filter((row) => row.kind !== 'nestedCheck').map((row) => row.key as string)
        expect(Object.keys(defaultOoba).filter((key) => key !== 'formating' && !rowKeys.includes(key)).sort()).toEqual([...OOBA_NO_EDITOR].sort())
        expect(Object.keys(defaultOoba.formating).filter((key) => key !== 'useName').sort()).toEqual([...FORMATING_NO_EDITOR].sort())
    })

    test('no allowlisted key has a preset path', () => {
        const keys = tablePaths('ooba').map((path) => PRESET_FIELDS[path].key as string)
        for (const key of [...OOBA_NO_EDITOR, ...FORMATING_NO_EDITOR]) {
            expect(keys, key).not.toContain(key)
        }
    })

    test('the argument keys with no row are exactly the template, the preset name and the seed', () => {
        const rowKeys = [OOBA_ARG_MODE_ROW.key, ...OOBA_ARG_ROWS.map((row) => row.key)] as string[]
        const stored = ['mode', 'turn_template', 'name1_instruct', 'name2_instruct', 'context_instruct', 'system_message', 'name1', 'name2', 'context', 'greeting', 'chat_instruct_command', 'preset', 'tokenizer', 'min_p', 'top_k', 'repetition_penalty', 'repetition_penalty_range', 'typical_p', 'tfs', 'top_a', 'epsilon_cutoff', 'eta_cutoff', 'guidance_scale', 'negative_prompt', 'penalty_alpha', 'mirostat_mode', 'mirostat_tau', 'mirostat_eta', 'temperature_last', 'do_sample', 'seed', 'encoder_repetition_penalty', 'no_repeat_ngram_size', 'min_length', 'num_beams', 'length_penalty', 'early_stopping', 'truncation_length', 'max_tokens_second', 'custom_token_bans', 'auto_max_new_tokens', 'ban_eos_token', 'add_bos_token', 'skip_special_tokens', 'grammar_string']
        expect(stored.filter((key) => !rowKeys.includes(key)).sort()).toEqual(['preset', 'seed', 'turn_template'])
        expect(rowKeys.filter((key) => !stored.includes(key))).toEqual([])
    })
})
