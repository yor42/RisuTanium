// @vitest-environment jsdom

/**
 * New Chat only picks (MC-13373): the Utility screen carries no preset editor, and its create and manage buttons open the
 * manager instead. T1.3 (regression reproducer): with no presets, in Hybrid, "Create a persona preset" opens the manager on a
 * new preset and the screen shows no editor; at the base it opened the inline `task-preset-editor`. T1.14 (compatibility
 * guard, passes before and after): the preset select and Home's chips list today's presets unchanged. The last test scans the
 * non-test sources for the retired editor.
 *
 * REAL: the screen, its engine, the manager flag and request, the page-mode store. MOCKED: the model request, the
 * desktop-transport probe, the confirm dialog, `downloadFile`, `DBState` and the model picker.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { flushSync, mount, unmount } from 'svelte'
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({ request: vi.fn() }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true) }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }) }
})

import { language } from 'src/lang'
import { closeManager, managerOpen, takeManagerRequest } from 'src/ts/manager/managerOpen'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { personaChips, taskPresetChips } from '../../UI/Home/homeHybrid'
import UtilityScreen from '../UtilityScreen.svelte'
import { takeUtilityLanding } from '../hybridEntry'
import { utilityOpen } from '../utilityGate'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(UtilityScreen, { target, props: {} }), target })
    flushSync()
    return target
}

const byId = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const buttonWithText = (root: HTMLElement, text: string) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)!

const PRESETS = [
    { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' },
    { id: 'p2', name: 'Plain', instructions: 'Plain.', model: 'gpt4o' },
]

function seed(presets: Array<Record<string, unknown>>): void {
    DBState.db = {
        taskPresets: presets,
        utilityWorkspaces: [],
        utilityConversations: [],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
}

beforeEach(async () => {
    resetPageStorageModeForTests()
    resetConversationWriter()
    seed([])
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = ''
    takeUtilityLanding()
    closeManager()
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    takeUtilityLanding()
    closeManager()
    utilityOpen.set(false)
    utilityConversation.mode = 'utility'
    resetPageStorageModeForTests()
})

describe('the Utility screen only picks', () => {
    test('T1.3 (R): in Hybrid with no presets, "Create a persona preset" opens the manager on a new preset, and no editor is on the screen', () => {
        utilityConversation.mode = 'hybrid'
        const root = open()

        buttonWithText(root, language.utility.createPersonaPreset).click()
        flushSync()

        expect(get(managerOpen)).toBe(true)
        expect(takeManagerRequest()).toEqual({ tab: 'presets', mode: 'hybrid', newPreset: true })
        expect(byId(root, 'task-preset-editor')).toBeNull()
        expect(root.querySelector('#task-preset-name')).toBeNull()
        expect(DBState.db.taskPresets).toHaveLength(0)
    })

    test('"Manage presets" opens the manager in the screen\'s mode and the screen stays as it was', () => {
        seed(PRESETS)
        utilitySelection.presetId = 'p1'
        const root = open()

        buttonWithText(root, language.utility.manager.manage).click()
        flushSync()

        expect(get(managerOpen)).toBe(true)
        expect(takeManagerRequest()).toEqual({ tab: 'presets', mode: 'utility' })
        expect(byId(root, 'utility-screen')).not.toBeNull()
        expect(utilitySelection.presetId).toBe('p1')
        expect(byId(root, 'task-preset-editor')).toBeNull()
    })

    test('T1.14 (G): the select still lists every preset, and Home\'s chips are today\'s', () => {
        seed(PRESETS)
        const root = open()

        const options = Array.from(root.querySelectorAll<HTMLOptionElement>('select[aria-labelledby="utility-preset-label"] option')).map((option) => option.textContent?.trim())
        expect(options).toEqual([language.utility.presetLabel, 'Fixer', 'Plain'])
        expect(personaChips(PRESETS).map((preset) => preset.id)).toEqual(['p1'])
        expect(taskPresetChips(PRESETS).map((preset) => preset.id)).toEqual(['p1', 'p2'])
    })

    test('no non-test source still carries the retired preset editor', () => {
        const hits: string[] = []
        const walk = (directory: string) => {
            for (const name of readdirSync(directory)) {
                const path = join(directory, name)
                if (statSync(path).isDirectory()) walk(path)
                else if (/\.(ts|svelte)$/.test(name) && !/\.test\./.test(name) && /TaskPresetEditor\.svelte|<TaskPresetEditor|task-preset-editor/.test(readFileSync(path, 'utf8'))) hits.push(path)
            }
        }
        walk(join(process.cwd(), 'src'))

        expect(hits).toEqual([])
    })
})
