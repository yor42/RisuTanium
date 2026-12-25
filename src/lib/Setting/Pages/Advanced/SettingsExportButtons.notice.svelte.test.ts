// @vitest-environment happy-dom

/**
 * The bug-report settings export (`SettingsExportButtons.svelte`): after the download and the clipboard copy
 * the web build says the download started, desktop keeps the exported text. The component is real; the
 * database, download, clipboard, alert and platform are mocked.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

const mocks = vi.hoisted(() => ({
    alertNormal: vi.fn(),
    downloadFile: vi.fn(async () => true),
    writeText: vi.fn(async () => {}),
}))
const platformBox = vi.hoisted(() => ({ isTauri: false }))

vi.mock(import('src/ts/model/modellist'), () => ({
    LLMModels: [{ id: 'built-in-model' }],
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platformBox.isTauri },
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/alert'), () => ({
    alertMd: vi.fn(),
    alertPlain: vi.fn(),
    alertNormal: mocks.alertNormal,
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: mocks.downloadFile,
    getRequestLogText: vi.fn(() => ''),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    appVer: '0.0.0',
    getDatabase: vi.fn(() => ({ aiModel: 'built-in-model' })),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: { statics: {} } },
}) as unknown as typeof import('src/ts/stores.svelte'))

import { language } from 'src/lang'
import SettingsExportButtons from './SettingsExportButtons.svelte'

let mounted: Record<string, unknown> | null = null

beforeEach(() => {
    vi.clearAllMocks()
    platformBox.isTauri = false
    vi.stubGlobal('safeStructuredClone', (value: unknown) => JSON.parse(JSON.stringify(value)))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: mocks.writeText }, configurable: true })
})

afterEach(() => {
    if (mounted) {
        void unmount(mounted)
        mounted = null
    }
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
})

function pressBugReport(): void {
    const target = document.body.appendChild(document.createElement('div'))
    mounted = mount(SettingsExportButtons, { target }) as Record<string, unknown>
    flushSync()
    const button = Array.from(target.querySelectorAll('button'))
        .find((candidate) => candidate.textContent?.includes(language.settingsPage.exportSettingsBugReport))
    expect(button).toBeDefined()
    button?.click()
}

async function clickBugReport(): Promise<void> {
    pressBugReport()
    await vi.waitFor(() => expect(mocks.alertNormal).toHaveBeenCalled())
}

describe('the bug-report settings export notice', () => {
    test('regression reproducer: on the web it says the download started', async () => {
        await clickBugReport()

        expect(mocks.downloadFile).toHaveBeenCalledTimes(1)
        expect(mocks.writeText).toHaveBeenCalledTimes(1)
        expect(mocks.alertNormal).toHaveBeenCalledWith(language.settingsReportDownloadStarted)
        expect(mocks.alertNormal).not.toHaveBeenCalledWith(language.settingsExported)
    })

    test('compatibility guard: on desktop it keeps the exported text', async () => {
        platformBox.isTauri = true
        await clickBugReport()

        expect(mocks.alertNormal).toHaveBeenCalledWith(language.settingsExported)
        expect(mocks.alertNormal).not.toHaveBeenCalledWith(language.settingsReportDownloadStarted)
    })

    test('regression reproducer: a cancelled picker skips both the clipboard copy and the notice', async () => {
        mocks.downloadFile.mockResolvedValueOnce(false)
        pressBugReport()
        await vi.waitFor(() => expect(mocks.downloadFile).toHaveBeenCalledTimes(1))
        await new Promise((resolve) => setTimeout(resolve, 20))

        expect(mocks.writeText).not.toHaveBeenCalled()
        expect(mocks.alertNormal).not.toHaveBeenCalled()
    })

    test('regression reproducer: C2 with no clipboard API the text is copied through execCommand and the notice shows', async () => {
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
        const copied: string[] = []
        Object.defineProperty(document, 'execCommand', {
            value: vi.fn(() => {
                copied.push(document.querySelector('textarea')?.value ?? '')
                return true
            }),
            configurable: true,
        })
        await clickBugReport()

        expect(copied).toHaveLength(1)
        expect(JSON.parse(copied[0])).toMatchObject({ aiModel: 'built-in-model' })
        expect(mocks.alertNormal).toHaveBeenCalledWith(language.settingsReportDownloadStarted)
    })

    test('regression reproducer: C7 when no copy path works the notice claims only the download', async () => {
        mocks.writeText.mockRejectedValueOnce(new Error('denied'))
        Object.defineProperty(document, 'execCommand', { value: vi.fn(() => false), configurable: true })
        await clickBugReport()

        expect(mocks.alertNormal).toHaveBeenCalledTimes(1)
        expect(mocks.alertNormal).toHaveBeenCalledWith(language.exportDownloadStarted)
        expect(mocks.alertNormal).not.toHaveBeenCalledWith(language.settingsReportDownloadStarted)
        expect(mocks.alertNormal).not.toHaveBeenCalledWith(language.settingsExported)
    })

    test('regression reproducer: C7 on desktop the failed copy shows the saved-export text, not the clipboard claim', async () => {
        platformBox.isTauri = true
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
        Object.defineProperty(document, 'execCommand', { value: vi.fn(() => false), configurable: true })
        await clickBugReport()

        expect(mocks.alertNormal).toHaveBeenCalledTimes(1)
        expect(mocks.alertNormal).toHaveBeenCalledWith(language.successExport)
        expect(mocks.alertNormal).not.toHaveBeenCalledWith(language.settingsExported)
    })
})
