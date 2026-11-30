// Closure of the OpenRouter rows (#706 stage b): the rows the shared placement module defines, the preset paths of the
// adapter table, the rows the Studio view hands the form and what the classic page rendered (the recorded golden) are one
// set. Compatibility guards over the new module: a row without a preset path, a path without a row or a view that drifts
// from the module fails here.
import { beforeEach, describe, expect, test, vi } from 'vitest'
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
import type { Database } from 'src/ts/storage/database.svelte'
import { OPENROUTER_LIST_ROWS, OPENROUTER_ROWS, openrouterRowsFor } from 'src/ts/setting/providerPlacement'
import { OPENROUTER_GOLDEN, OPENROUTER_MATRIX } from 'src/lib/Setting/Pages/providerMatrix.test-helpers'
import { PRESET_FIELDS, type PresetPath } from '../presetFields'
import { openrouterPathOf, presetProviderView } from '../presetProvider'
import { presetNamed, seedPresetDb } from './presetFixture.test-helpers'

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>

// The preset paths of the adapter table that belong to the OpenRouter rows: the slot's own request model key and every
// key of the `openrouterProvider` container.
function openrouterTablePaths(): PresetPath[] {
    return (Object.keys(PRESET_FIELDS) as PresetPath[]).filter((path) => {
        const spec = PRESET_FIELDS[path]
        return spec.slot === 'openrouterProvider' || spec.slot === 'openrouterRequestModel'
    })
}

let ids: string[]

beforeEach(() => {
    ids = seedPresetDb([presetNamed('A', 'a=A')], 0, 'a=A')
    dbBag().aiModel = 'gpt4o'
    dbBag().subModel = 'gpt4o'
    dbBag().useInstructPrompt = false
    dbBag().instructChatTemplate = 'chatml'
})

describe('C-b1: the module rows and the adapter table are one set', () => {
    test('every module row has exactly one preset path and every OpenRouter table path has a module row', () => {
        const paths = OPENROUTER_ROWS.map((row) => openrouterPathOf(row))
        expect(new Set(paths).size).toBe(OPENROUTER_ROWS.length)
        expect([...paths].sort()).toEqual(openrouterTablePaths().sort())
    })

    test('the path lookup is total: a request model row is the slot key, a list row a container key', () => {
        for (const row of OPENROUTER_ROWS) {
            const spec = PRESET_FIELDS[openrouterPathOf(row)]
            if (row.container === null) {
                expect(spec.slot).toBe(row.field)
                expect(spec.key).toBeUndefined()
            } else {
                expect(spec.slot).toBe(row.container)
                expect(spec.key).toBe(row.field)
                expect(spec.value).toBe('textList')
            }
        }
    })

    test('the no-editor allowlist: every key of the stored container minus the list rows is empty', () => {
        const stored: (keyof Database['openrouterProvider'])[] = ['order', 'only', 'ignore']
        const rowFields: string[] = OPENROUTER_LIST_ROWS.map((row) => row.field)
        expect(stored.filter((key) => !rowFields.includes(key))).toEqual([])
        expect(rowFields.filter((field) => !stored.includes(field as keyof Database['openrouterProvider']))).toEqual([])
    })
})

describe('C-b1: the Studio view, the module and the classic golden agree over the matrix', () => {
    for (const row of OPENROUTER_MATRIX) {
        test(row.name, () => {
            dbBag().aiModel = row.aiModel
            dbBag().subModel = row.subModel
            dbBag().useInstructPrompt = row.useInstructPrompt
            const golden = OPENROUTER_GOLDEN[row.name]
            const view = presetProviderView(ids[0]).openrouterRows
            expect(view).toEqual(openrouterRowsFor(row.aiModel, row.subModel))
            expect(view.map((viewRow) => viewRow.id)).toEqual([
                ...(golden.requestModel.length > 0 ? ['requestModel'] : []),
                ...(golden.lists ? OPENROUTER_LIST_ROWS.map((listRow) => listRow.id) : []),
            ])
        })
    }
})
