/**
 * T1-GATE: the sync folder is offered in a development build only. A release build (`DEV` false) has no section, no row and
 * no search hit; a development build has all three.
 *
 * MOCKED: the application modules the setting data files import for their click handlers, as in `settingsSearch.test.ts`.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { LLMModel } from '../../model/types'
import type { Database } from '../../storage/database.svelte'

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(),
    sleep: vi.fn(),
    selectFileByDom: vi.fn(),
}) as unknown as typeof import('src/ts/util'))
vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))
vi.mock(import('src/ts/gui/guisize'), () => ({
    guiSizeText: vi.fn(),
    updateGuisize: vi.fn(),
}) as unknown as typeof import('src/ts/gui/guisize'))
vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))
vi.mock(import('src/ts/stores.svelte'), () => ({
    CustomGUISettingMenuStore: { set: vi.fn() },
    DBState: { db: {} },
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/alert'), () => ({
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertConfirm: vi.fn(),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    alertMd: vi.fn(),
    alertClear: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/translator/translator'), () => ({
    exportLLMCacheAsJSON: vi.fn(),
    importLLMCacheFromJSON: vi.fn(),
    clearLLMCache: vi.fn(),
}) as unknown as typeof import('src/ts/translator/translator'))
vi.mock(import('src/ts/exportNotice'), () => ({
    downloadNotice: vi.fn(),
}) as unknown as typeof import('src/ts/exportNotice'))

import { languageEnglish } from '../../../lang/en'
import { DATA_SHELL_SECTIONS, dataActionItem } from '../../setting/dataShellSettingsData'
import { buildSearchSources } from '../../setting/settingsSearchSources'
import type { SettingContext } from '../../setting/types'

const db: Pick<Database, 'instructChatTemplate' | 'aiModel'> = { instructChatTemplate: 'chatml', aiModel: 'gemini-3-flash-preview' }
const model: Pick<LLMModel, 'flags' | 'parameters'> = { flags: [], parameters: [] }
const ctx: SettingContext = { db: db as Database, modelInfo: model as LLMModel, subModelInfo: model as LLMModel }

/** Everything the three places answer under the current `DEV` value. */
function offered(): { section: boolean, row: boolean, item: boolean, hit: boolean } {
    const section = DATA_SHELL_SECTIONS.find(held => held.id === 'data.sync')!
    const row = section.rows.find(held => held.kind === 'shell' && held.id === 'data.syncFolder')!
    return {
        section: section.when?.(ctx.db) ?? true,
        row: row.kind === 'shell' ? row.condition?.(ctx) ?? true : true,
        item: dataActionItem('data.syncFolder').condition?.(ctx) ?? true,
        hit: buildSearchSources(ctx).some(source => source.id === 'data.syncFolder'),
    }
}

afterEach(() => {
    vi.unstubAllEnvs()
})

describe('T1-GATE', () => {
    test('DEV false: no section, no row, no search hit (mutants M1, M2)', () => {
        vi.stubEnv('DEV', false)
        expect(offered()).toEqual({ section: false, row: false, item: false, hit: false })
    })

    test('DEV true: all of them', () => {
        vi.stubEnv('DEV', true)
        expect(offered()).toEqual({ section: true, row: true, item: true, hit: true })
    })

    test('the section has its own label and sits between backup and transfer', () => {
        const ids = DATA_SHELL_SECTIONS.map(section => section.id)
        expect(ids.indexOf('data.sync')).toBe(ids.indexOf('data.backup') + 1)
        expect(ids.indexOf('data.transfer')).toBe(ids.indexOf('data.sync') + 1)
        const section = DATA_SHELL_SECTIONS.find(held => held.id === 'data.sync')!
        expect(languageEnglish[section.labelKey as keyof typeof languageEnglish]).toBe(languageEnglish.syncFolder.title)
        expect(dataActionItem('data.syncFolder').labelKey).toBe(section.labelKey)
    })
})
