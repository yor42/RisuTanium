// Closure of the NovelAI and NovelList rows (#706 stage d): the rows the shared module defines, the preset paths of the adapter
// table, the registry rows and the session row are one set, in one order; the module's literals equal what the working
// settings default to and what load fills at the preset boundary; a stored key with no row is on a computed allowlist.
// All tests are compatibility guards over the new module and the closed tables: a row without a path, a path without a row,
// a literal that drifts from `prebuiltNAIpresets`, `defaultAIN` or `PRESET_NESTED_FILLS`, or a key left without a row fails here.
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

import { DBState } from 'src/ts/stores.svelte'
import { defaultAIN, PRESET_NESTED_FILLS, presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { prebuiltNAIpresets } from 'src/ts/process/templates/templates'
import { AIN_ROWS, NAI_FLAG_ROWS, NAI_ROWS, type NaiRow } from 'src/ts/setting/novelBlocks'
import { FIELD_SPECS } from 'src/ts/studio/history/fieldRegistry'
import { SESSION_OWNER_KINDS } from 'src/ts/studio/history/sessionKinds'
import { PRESET_706D_BOOLEAN_PATHS, PRESET_706D_NUMBER_PATHS, PRESET_706D_PATHS, PRESET_706D_TEXT_PATHS, PRESET_706F_PATHS, PRESET_707A_PATHS, PRESET_2548_PATHS } from 'src/ts/studio/history/tests/presetPaths.test-helpers'
import { PRESET_FIELDS, type PresetFieldSpec, type PresetPath } from '../presetFields'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'

const NAI_ROW_LIST: readonly NaiRow[] = NAI_ROWS
const tablePaths = (slot: 'NAISettings' | 'ainconfig'): PresetPath[] => (Object.keys(PRESET_FIELDS) as PresetPath[]).filter((path) => PRESET_FIELDS[path].slot === slot)
const FLAG_KEYS = ['NAIadventure', 'NAIappendName'] as const
const flagPaths = (): PresetPath[] => (Object.keys(PRESET_FIELDS) as PresetPath[]).filter((path) => PRESET_FIELDS[path].key === undefined && (FLAG_KEYS as readonly string[]).includes(PRESET_FIELDS[path].slot))

function pathOfLeaf(slot: 'NAISettings' | 'ainconfig', key: string): PresetPath {
    const found = tablePaths(slot).filter((path) => PRESET_FIELDS[path].key === key)
    expect(found, key).toHaveLength(1)
    return found[0]
}

// The path of every module row, in the module's own order: the NovelAI rows, the NovelList rows, the flags.
function modulePaths(): PresetPath[] {
    return [
        ...NAI_ROWS.map((row) => pathOfLeaf('NAISettings', row.key)),
        ...AIN_ROWS.map((row) => pathOfLeaf('ainconfig', row.key)),
        ...NAI_FLAG_ROWS.map((row) => {
            const found = flagPaths().filter((path) => PRESET_FIELDS[path].slot === row.key)
            expect(found, row.key).toHaveLength(1)
            return found[0]
        }),
    ]
}

describe('C-d1: the module rows, the adapter table, the registry and the session row are one set, in one order', () => {
    test('the module has 15 NovelAI rows, 7 NovelList rows and 2 flags, each with exactly one path and no table path without a row', () => {
        expect(NAI_ROWS).toHaveLength(15)
        expect(AIN_ROWS).toHaveLength(7)
        expect(NAI_FLAG_ROWS).toHaveLength(2)
        const paths = modulePaths()
        expect(new Set(paths).size).toBe(24)
        expect([...tablePaths('NAISettings'), ...tablePaths('ainconfig'), ...flagPaths()].sort()).toEqual([...paths].sort())
    })

    test('the table, the registry and the session row hold the same 24 paths, in the module order, at the end', () => {
        expect(modulePaths()).toEqual([...PRESET_706D_PATHS])
        // The 76 stage f paths end every list; the table lacks the pair, the session row and the registry hold it.
        // The stage 707a path follows them in the table and the session row; the registry holds it before the greetings.
        const tableAfter = PRESET_706F_PATHS.length - 1 + PRESET_707A_PATHS.length + PRESET_2548_PATHS.length
        const listsAfter = PRESET_706F_PATHS.length
        const sessionAfter = listsAfter + PRESET_707A_PATHS.length + PRESET_2548_PATHS.length
        expect(Object.keys(PRESET_FIELDS).slice(-26 - tableAfter, -2 - tableAfter)).toEqual([...PRESET_706D_PATHS])
        expect(SESSION_OWNER_KINDS.preset.setPaths.slice(-26 - sessionAfter, -2 - sessionAfter)).toEqual([...PRESET_706D_PATHS])
        // Non-preset rows may follow the stage f rows in the registry; count the window from the last stage f path.
        const registryKeys = Object.keys(FIELD_SPECS)
        const registryAfter = registryKeys.length - 1 - registryKeys.indexOf(PRESET_706F_PATHS[PRESET_706F_PATHS.length - 1]) + listsAfter
        expect(registryKeys.slice(-26 - registryAfter, -2 - registryAfter)).toEqual([...PRESET_706D_PATHS])
    })

    test('the kind counts: 20 number paths, 2 texts, 2 booleans', () => {
        const kinds = (kind: string): PresetPath[] => PRESET_706D_PATHS.filter((path) => FIELD_SPECS[path].value === kind)
        expect(kinds('number')).toEqual([...PRESET_706D_NUMBER_PATHS])
        expect(kinds('text')).toEqual([...PRESET_706D_TEXT_PATHS])
        expect(kinds('bool')).toEqual([...PRESET_706D_BOOLEAN_PATHS])
        for (const path of PRESET_706D_PATHS) {
            expect(PRESET_FIELDS[path].value, path).toBe(FIELD_SPECS[path].value)
        }
    })

    test('every registry row keeps foreign readings, is session-only and editable when absent', () => {
        for (const path of PRESET_706D_PATHS) {
            expect(FIELD_SPECS[path].keepForeign, path).toBe(true)
            expect(FIELD_SPECS[path].holders, path).toEqual([])
            expect(FIELD_SPECS[path].editWhenAbsent, path).toBe(true)
        }
    })
})

describe('C-d1: the kind, range, absent rule and default of each path are the module row\'s', () => {
    test('a NovelAI slider with a working default keeps; the three read-default sliders read their fill; a text row reads the empty text', () => {
        for (const row of NAI_ROW_LIST) {
            const spec: PresetFieldSpec = PRESET_FIELDS[pathOfLeaf('NAISettings', row.key)]
            expect(spec.slot, row.key).toBe('NAISettings')
            expect(spec.db, row.key).toBe('NAIsettings')
            if (row.kind === 'text') {
                expect(spec.value, row.key).toBe('text')
                expect(spec.absent, row.key).toEqual({ default: '' })
                expect(spec.workingDefault, row.key).toBeUndefined()
            } else if (row.workingDefault !== undefined) {
                expect(spec.value, row.key).toBe('number')
                expect(spec.absent, row.key).toBe('keeps')
                expect(spec.workingDefault, row.key).toBe(row.workingDefault)
                expect(spec.range, row.key).toEqual({ min: row.min, max: row.max })
            } else {
                expect(spec.value, row.key).toBe('number')
                expect(spec.absent, row.key).toEqual({ default: row.readDefault })
                expect(spec.workingDefault, `${row.key} has no working default`).toBeUndefined()
                expect(spec.range, row.key).toEqual({ min: row.min, max: row.max })
            }
        }
    })

    test('a NovelList slider keeps with its working default, and the flags are plain not-set copies', () => {
        for (const row of AIN_ROWS) {
            const spec = PRESET_FIELDS[pathOfLeaf('ainconfig', row.key)]
            expect(spec.db, row.key).toBe('ainconfig')
            expect(spec.value, row.key).toBe('number')
            expect(spec.absent, row.key).toBe('keeps')
            expect(spec.workingDefault, row.key).toBe(row.workingDefault)
            expect(spec.range, row.key).toEqual({ min: row.min, max: row.max })
        }
        for (const row of NAI_FLAG_ROWS) {
            const spec = PRESET_FIELDS[flagPaths().find((path) => PRESET_FIELDS[path].slot === row.key) as PresetPath]
            expect(spec.db, row.key).toBe(row.key)
            expect(spec.value, row.key).toBe('bool')
            expect(spec.absent, row.key).toBe('notSet')
            expect(spec.key, row.key).toBeUndefined()
        }
    })
})

describe('C-d1: the module literals equal the working defaults and the fills', () => {
    test('the read-default rows are exactly the keys and values of PRESET_NESTED_FILLS.NAISettings', () => {
        const readDefaults = Object.fromEntries(NAI_ROW_LIST.flatMap((row) => (row.kind === 'slider' && row.workingDefault === undefined ? [[row.key, row.readDefault]] : [])))
        expect(readDefaults).toEqual(PRESET_NESTED_FILLS.NAISettings)
    })

    test('every working default is the prebuilt NovelAI value or the default NovelList value, and lies inside its range', () => {
        for (const row of NAI_ROW_LIST) {
            if (row.kind === 'slider' && row.workingDefault !== undefined) {
                expect(row.workingDefault, row.key).toBe(prebuiltNAIpresets[row.key])
                expect(row.workingDefault, row.key).toBeGreaterThanOrEqual(row.min)
                expect(row.workingDefault, row.key).toBeLessThanOrEqual(row.max)
            }
            if (row.kind === 'slider') {
                const fill = row.workingDefault ?? row.readDefault
                expect(fill, row.key).toBeGreaterThanOrEqual(row.min)
                expect(fill, row.key).toBeLessThanOrEqual(row.max)
            }
            if (row.kind === 'text') {
                expect(prebuiltNAIpresets[row.key], row.key).toBe(row.readDefault)
            }
        }
        for (const row of AIN_ROWS) {
            expect(row.workingDefault, row.key).toBe(defaultAIN[row.key])
            expect(row.workingDefault, row.key).toBeGreaterThanOrEqual(row.min)
            expect(row.workingDefault, row.key).toBeLessThanOrEqual(row.max)
        }
    })
})

describe('C-d1: a stored key with no row is on a computed allowlist (the no-editor rule)', () => {
    // The producer's output for a database seeded as load seeds it, so a key the producer writes that the module does not
    // name is found here and not by a hand-kept list.
    function produced() {
        seedPresetDb([presetNamed('A', 'a')], 0, 'a')
        const db = DBState.db as unknown as Record<string, unknown>
        db.NAIsettings = { ...structuredClone(prebuiltNAIpresets), cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 }
        db.ainconfig = structuredClone(defaultAIN)
        db.NAIadventure = false
        db.NAIappendName = true
        return presetFromWorkingSettings(DBState.db as unknown as Database, 'P', '')
    }

    test('the NovelAI keys with no row are exactly the unused presence key', () => {
        const slot = produced()
        const rowKeys = NAI_ROWS.map((row) => row.key as string)
        expect(Object.keys(slot.NAISettings ?? {}).filter((key) => !rowKeys.includes(key)).sort()).toEqual(['repostitionPenaltyPresence'])
        expect(rowKeys.filter((key) => !Object.keys(slot.NAISettings ?? {}).includes(key))).toEqual([])
    })

    test('the NovelList keys with no row are exactly the bad words and the stop tokens', () => {
        const slot = produced()
        const rowKeys = AIN_ROWS.map((row) => row.key as string)
        expect(Object.keys(slot.ainconfig ?? {}).filter((key) => !rowKeys.includes(key)).sort()).toEqual(['badwords', 'stoptokens'])
        expect(rowKeys.filter((key) => !Object.keys(slot.ainconfig ?? {}).includes(key))).toEqual([])
    })

    test('the producer writes the flags and no allowlisted key has a preset path', () => {
        const slot = produced()
        expect(Object.hasOwn(slot, 'NAIadventure')).toBe(true)
        expect(Object.hasOwn(slot, 'NAIappendName')).toBe(true)
        const keys = [...tablePaths('NAISettings'), ...tablePaths('ainconfig')].map((path) => PRESET_FIELDS[path].key as string)
        for (const key of ['repostitionPenaltyPresence', 'badwords', 'stoptokens']) {
            expect(keys, key).not.toContain(key)
        }
    })
})
