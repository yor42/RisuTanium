// @vitest-environment happy-dom

/**
 * The onboarding editor in the Scripts tab of the REAL `CharConfig.svelte` (through `CharConfigPanel.svelte`): it
 * follows the trigger list for a character, takes the character's id, and a private character reaches no editor because
 * its Scripts tab is unreachable. The editor itself is a marker stand-in; its behaviour is in
 * `OnboardingEditor.svelte.test.ts`. Mocks follow `CharConfig.lowLevelAccess.svelte.test.ts`.
 * Labels: R = regression reproducer (its paired scratch mutant is the evidence for the new insertion), G = guard.
 */

import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

//#region module mocks

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selIdState: { selId: 0 },
        CharConfigSubMenu: writable(2),
        MobileGUI: writable(false),
        selectedCharID: writable(0),
        hypaV3ModalOpen: writable(false),
        disableHighlight: writable(true),
        popUpEditorStore: writable(null),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/tokenizer'), () => ({
    tokenizeAccurate: vi.fn(async () => 0),
}) as unknown as typeof import('src/ts/tokenizer'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getCurrentCharacter: vi.fn(() => null),
    saveImage: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/characters'), () => ({
    addCharEmotion: vi.fn(),
    addingEmotion: writable(false),
    getCharImage: vi.fn(() => ''),
    rmCharEmotion: vi.fn(),
    selectCharImg: vi.fn(),
    makeGroupImage: vi.fn(),
    removeChar: vi.fn(),
    changeCharImage: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/alert'), () => ({
    alertNormal: vi.fn(),
    showHypaV2Alert: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/util'), () => ({
    findCharacterbyId: vi.fn(() => null),
    getAuthorNoteDefaultText: vi.fn(() => ''),
    selectMultipleFile: vi.fn(),
    selectSingleFile: vi.fn(),
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/characterCards'), () => ({
    exportChar: vi.fn(),
    openRealmUpload: vi.fn(),
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/process/tts'), () => ({
    getElevenTTSVoices: vi.fn(async () => []),
    getWebSpeechTTSVoices: vi.fn(() => []),
    getVOICEVOXVoices: vi.fn(async () => []),
    getNovelAIVoices: vi.fn(() => []),
    oaiVoices: [],
}) as unknown as typeof import('src/ts/process/tts'))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    getFileSrc: vi.fn(async () => ''),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/process/group'), () => ({
    addGroupChar: vi.fn(),
    rmCharFromGroup: vi.fn(),
}) as unknown as typeof import('src/ts/process/group'))

vi.mock(import('src/ts/process/inlayScreen'), () => ({
    updateInlayScreen: vi.fn((c: unknown) => c),
}) as unknown as typeof import('src/ts/process/inlayScreen'))

vi.mock(import('src/ts/process/transformers'), () => ({
    registerOnnxModel: vi.fn(),
}) as unknown as typeof import('src/ts/process/transformers'))

vi.mock(import('src/ts/process/modules'), () => ({
    applyModule: vi.fn(),
    getModuleAssets: vi.fn(() => []),
    getModuleLorebooks: vi.fn(() => []),
    getModules: vi.fn(() => []),
    getModuleToggles: vi.fn(() => ''),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/process/scripts'), () => ({
    exportRegex: vi.fn(),
    importRegex: vi.fn(),
}) as unknown as typeof import('src/ts/process/scripts'))

vi.mock(import('src/ts/interchangeability'), () => ({
    convertCharacterToModule: vi.fn(),
}) as unknown as typeof import('src/ts/interchangeability'))

vi.mock('./LoreBook/LoreBookSetting.svelte', () => ({ default: (_target: unknown) => ({ destroy: () => {} }) }))
vi.mock('./Scripts/RegexList.svelte', () => ({ default: (_target: unknown) => ({ destroy: () => {} }) }))
// Stand-ins that leave a marker, so the test reads the order of the Scripts tab.
vi.mock('./Scripts/TriggerList.svelte', () => ({ default: (anchor: Comment) => { const el = document.createElement('div'); el.setAttribute('data-test', 'trigger-list'); anchor.before(el); return {} } }))
vi.mock('./OnboardingEditor.svelte', () => ({ default: (anchor: Comment, props: { chaId: string }) => { const el = document.createElement('div'); el.setAttribute('data-test', 'onboarding-editor'); el.setAttribute('data-chaid', props.chaId); anchor.before(el); return {} } }))
vi.mock('./Toggles.svelte', () => ({ default: (_target: unknown) => ({ destroy: () => {} }) }))
vi.mock('./BarIcon.svelte', () => ({ default: (_target: unknown) => ({ destroy: () => {} }) }))
vi.mock('../Others/Help.svelte', () => ({ default: (_target: unknown) => ({ destroy: () => {} }) }))
vi.mock('../UI/GUI/MultiLangInput.svelte', () => ({ default: (_target: unknown) => ({ destroy: () => {} }) }))

//#endregion

import { CharConfigSubMenu, DBState } from 'src/ts/stores.svelte'
import CharConfig from './CharConfig.svelte'

const mountedTargets: HTMLElement[] = []
const mountedInstances: unknown[] = []

type Patch = Record<string, unknown>

function install(type: 'character' | 'group', patch: Patch = {}): void {
    DBState.db = {
        characters: [{
            chaId: 'char-a',
            name: 'Alpha',
            type,
            chatPage: 0,
            chats: [{ id: 'chat-a', message: [], scriptstate: {} }],
            characters: [],
            characterActive: [],
            characterTalks: [],
            bias: [],
            personality: '',
            scenario: '',
            additionalData: {},
            depth_prompt: { depth: 0, prompt: '' },
            alternateGreetings: [],
            customscript: [],
            triggerscript: [],
            additionalAssets: [],
            emotionImages: [],
            utilityBot: false,
            ...patch,
        }],
        personas: [],
        modules: [],
    } as never
}

async function mountConfig(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mountedTargets.push(target)
    mountedInstances.push(mount(CharConfig, { target, props: {} }))
    flushSync()
    await tick()
    flushSync()
    await new Promise((resolve) => setTimeout(resolve, 20))
    flushSync()
    return target
}

beforeEach(() => {
    window.innerWidth = 1024
    CharConfigSubMenu.set(4)
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(async () => {
    vi.restoreAllMocks()
    for (const instance of mountedInstances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    mountedTargets.splice(0).forEach((t) => t.remove())
    document.body.replaceChildren()
})

describe('the onboarding editor in the Scripts tab', () => {
    test('CP1 R: a character shows the editor for its own id, after the trigger list', async () => {
        install('character')
        const root = await mountConfig()
        const editor = root.querySelector('[data-test="onboarding-editor"]')
        expect(editor).not.toBeNull()
        expect(editor!.getAttribute('data-chaid')).toBe('char-a')
        const trigger = root.querySelector('[data-test="trigger-list"]')
        expect(trigger).not.toBeNull()
        expect(trigger!.compareDocumentPosition(editor!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    test('CP1 G: a private character reaches no editor (passes before and after; the tab itself is unreachable)', async () => {
        install('character', { license: 'private' })
        const root = await mountConfig()
        expect(root.querySelector('[data-test="onboarding-editor"]')).toBeNull()
    })

    test('CP1 G: a group shows no editor (passes before and after)', async () => {
        install('group')
        const root = await mountConfig()
        expect(root.querySelector('[data-test="onboarding-editor"]')).toBeNull()
    })
})
