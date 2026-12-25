// @vitest-environment happy-dom

/**
 * The settings bug-report export (`SettingsExportButtons.svelte`) holds no
 * value of any database-scope credential entry of `SECRET_FIELDS`, in the
 * downloaded file or the copied text. The database is built from the registry
 * (one sentinel per credential path) and handed through a mocked
 * `getDatabase`; the component, the clone polyfill and the registry are real.
 *
 * `reproducer:` fails on a component that copies the field into the report.
 * `guard:` passes before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { language } from 'src/lang'
// Installs the real `globalThis.safeStructuredClone`, the same way `src/main.ts` does.
import 'src/ts/polyfill'
import { missingSentinels, sentinelObject, sentinelsIn } from 'src/ts/storage/tests/shareStripFixture'
import { SLOT_KEY_CANARY, URL_CANARY, WRITER_SHAPED, cloned } from 'src/ts/process/mcp/library/tests/mcpServerFixtures'

const { liveDb, downloadFileMock } = vi.hoisted(() => ({
    liveDb: { value: {} as Record<string, unknown> },
    downloadFileMock: vi.fn(async (_name: string, _bytes: Uint8Array) => true),
}))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    appVer: '0.0.0',
    getDatabase: vi.fn(() => liveDb.value),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: downloadFileMock,
    getRequestLogText: vi.fn(() => ''),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertMd: vi.fn(),
    alertPlain: vi.fn(),
    alertNormal: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/model/modellist'), () => ({
    LLMModels: [{ id: 'built-in-model' }],
}) as unknown as typeof import('src/ts/model/modellist'))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} },
}) as unknown as typeof import('src/ts/stores.svelte'))

import SettingsExportButtons from 'src/lib/Setting/Pages/Advanced/SettingsExportButtons.svelte'

let target: HTMLElement
let instance: Record<string, unknown> | null = null
let clipboardText = ''

beforeEach(() => {
    downloadFileMock.mockClear()
    clipboardText = ''
    Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: vi.fn(async (text: string) => { clipboardText = text }) },
    })
    target = document.createElement('div')
    document.body.appendChild(target)
})

afterEach(() => {
    if (instance !== null) {
        void unmount(instance as never)
        instance = null
    }
    target.remove()
})

async function exportReport(): Promise<{ text: string, report: Record<string, unknown> }> {
    instance = mount(SettingsExportButtons, { target, props: {} }) as unknown as Record<string, unknown>
    flushSync()
    const button = Array.from(target.querySelectorAll('button'))
        .find((candidate) => candidate.textContent?.includes(language.settingsPage.exportSettingsBugReport))
    expect(button).toBeDefined()
    button!.click()
    await vi.waitFor(() => expect(downloadFileMock).toHaveBeenCalledTimes(1))
    const text = new TextDecoder().decode(downloadFileMock.mock.calls[0][1])
    await vi.waitFor(() => expect(clipboardText).not.toBe(''))
    expect(clipboardText).toBe(text)
    return { text, report: JSON.parse(text) as Record<string, unknown> }
}

describe('settings bug-report export: credential entries of the registry', () => {
    const { object, leaves } = sentinelObject('database')

    test('reproducer: no database credential sentinel remains, whatever the field is called', async () => {
        liveDb.value = { ...object, temperature: 0.7 }
        expect(missingSentinels(liveDb.value, leaves)).toEqual([])

        const { text, report } = await exportReport()

        expect(report.temperature).toBe(0.7)
        expect(report.additionalParams).toBe('(entries: 1, left out)')
        expect(sentinelsIn(text, leaves)).toEqual([])
        expect(clipboardText).not.toContain('SENTINEL:')
    })

    test('reproducer: the connection store is only counted and the working proxy reference is left out', async () => {
        liveDb.value = {
            temperature: 0.7,
            proxyConnectionId: 'conn-1',
            connections: [{ id: 'conn-1', name: 'host-name-sentinel', provider: 'reverse_proxy', key: 'SENTINEL:connection-key', url: 'https://url-sentinel.invalid/v1' }],
        }

        const { text, report } = await exportReport()

        expect(report.connections).toBe('(entries: 1, left out)')
        expect(Object.hasOwn(report, 'proxyConnectionId')).toBe(false)
        expect(text).not.toContain('url-sentinel')
        expect(text).not.toContain('host-name-sentinel')
        expect(text).not.toContain('SENTINEL:connection-key')
    })

    test('T49 reproducer: the MCP servers are only counted, URL and slot value are left out', async () => {
        liveDb.value = { temperature: 0.7, utilityMcpServers: [cloned(WRITER_SHAPED)] }

        const { text, report } = await exportReport()

        expect(report.utilityMcpServers).toBe('(entries: 1, left out)')
        expect(text).not.toContain(URL_CANARY)
        expect(text).not.toContain(SLOT_KEY_CANARY)
        expect(report.temperature).toBe(0.7)
    })

    test('guard: ordinary settings and a known tokenizer name are kept', async () => {
        liveDb.value = {
            ...object,
            temperature: 0.7,
            customTokenizer: 'claude',
        }

        const { report } = await exportReport()

        expect(report.temperature).toBe(0.7)
        expect(report.customTokenizer).toBe('claude')
    })
})

describe('settings bug-report export: what a person wrote or received (#2942)', () => {
    const CANARY = 'CANARY-written-text'
    const written: Record<string, unknown> = {
        utilityConversations: [{ v: 1, id: 'c1', title: CANARY, turns: [{ role: 'user', text: CANARY }] }],
        utilityMemory: { v: 1, notes: [{ id: 'n1', text: CANARY }] },
        utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1', name: CANARY, persona: CANARY }],
        utilitySchedules: [{ v: 1, id: 's1', prompt: CANARY }],
        utilityWorkspaces: [{ id: 'w1', name: CANARY, files: [{ path: CANARY, text: CANARY }] }],
        utilityLibrary: [{ v: 1, id: 'l1', name: CANARY }],
        taskPresets: [{ id: 't1', name: CANARY, prompt: CANARY }],
        slashCommands: [{ v: 1, id: 'd1', name: CANARY, text: CANARY }],
        chatDrafts: [{ chatId: 'x1', edits: [{ text: CANARY }] }],
        presetFolders: [{ id: 'f1', name: CANARY }],
        loadouts: [{ name: CANARY }],
        lastLoadedLoadoutName: CANARY,
        mainPrompt: CANARY,
        customCSS: CANARY,
        guiHTML: CANARY,
        customBackground: CANARY,
        risutaniumCharMeta: { [CANARY]: { memo: CANARY } },
        risutaniumModulePresets: { presets: [{ name: CANARY }] },
        pluginCustomStorage: { [CANARY]: CANARY },
        [`plugin-${CANARY}`]: CANARY,
    }

    test('reproducer: none of it is in the file or in the copied text', async () => {
        liveDb.value = { temperature: 0.7, ...cloned(written) }

        const { text, report } = await exportReport()

        expect(text).not.toContain(CANARY)
        expect(clipboardText).not.toContain(CANARY)
        expect(report.temperature).toBe(0.7)
        expect(report.utilityConversations).toBe('(entries: 1, left out)')
        expect(report.customCSS).toBe('(filled, left out)')
        expect(report.leftOut).toContain('utilityMemory')
        expect(report.unknownFields).toBe(1)
    })

    test('guard: the export changes nothing in the database', async () => {
        liveDb.value = { temperature: 0.7, ...cloned(written) }
        const before = JSON.stringify(liveDb.value)

        await exportReport()

        expect(JSON.stringify(liveDb.value)).toBe(before)
    })
})
