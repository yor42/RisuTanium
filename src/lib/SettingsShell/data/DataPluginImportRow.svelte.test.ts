// @vitest-environment jsdom

/**
 * The Settings > Data row "Import plugin data" on its own: its label, that a tap runs the library import once through the
 * data actions' single-flight rule, that a tap while another data action runs adds no call and the button says it is
 * disabled, and that the row asks nothing of the page's storage mode (the run itself shows the one notice on a page that
 * cannot save, T5-N20). MOCKED: the run engine and the stores the settings utilities read.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const engine = vi.hoisted(() => ({ run: vi.fn() }))

vi.mock('../../../ts/pluginImport/run', () => ({ runPluginImport: engine.run }))
vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as import('../../../ts/storage/database.svelte').Database })
    return {
        DBState: state,
        additionalSettingsMenu: [],
        easyPanelStore: { open: false },
        SettingsMenuIndex: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('../../../ts/stores.svelte')
})
vi.mock(import('../../../ts/platform'), () => ({ isTauri: false, isNodeServer: false }) as unknown as typeof import('../../../ts/platform'))
vi.mock('../../../ts/storage/cleanUpUnusedFiles', () => ({ cleanUpOfferedFor: () => true }))

import { language } from '../../../lang'
import { dataSheetState, runDataAction } from '../../../ts/setting/dataSheets.svelte'
import DataPluginImportRow from './DataPluginImportRow.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

function show(): HTMLButtonElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(DataPluginImportRow, { target, props: {} }))
    flushSync()
    return target.querySelector('button') as HTMLButtonElement
}

beforeEach(() => {
    engine.run.mockReset()
    engine.run.mockResolvedValue({ status: 'finished' })
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
})

describe('the plugin import row', () => {
    test('shows its English label and runs the import once per tap', async () => {
        const button = show()

        expect(button.textContent?.trim()).toBe(language.pluginImportRow)
        expect(button.getAttribute('data-part')).toBe('settings-data-action')
        button.click()
        await settle()

        expect(engine.run).toHaveBeenCalledTimes(1)
        expect(button.getAttribute('aria-disabled')).toBeNull()
    })

    test('while another data action runs a tap adds no call and the button says it is disabled; afterwards it works again', async () => {
        const button = show()
        let release: () => void = () => {}
        const other = runDataAction(() => new Promise<void>((resolve) => { release = resolve }))
        await settle()
        expect(dataSheetState.running).toBe(true)
        expect(button.getAttribute('aria-disabled')).toBe('true')

        button.click()
        await settle()
        expect(engine.run).not.toHaveBeenCalled()

        release()
        await other
        await settle()
        button.click()
        await settle()
        expect(engine.run).toHaveBeenCalledTimes(1)
    })

    test('the label is the one the search item names', async () => {
        const { dataActionItem } = await import('../../../ts/setting/dataShellSettingsData')

        expect(dataActionItem('data.pluginImport').labelKey).toBe('pluginImportRow')
        expect(typeof language.pluginImportRow).toBe('string')
    })
})
