// @vitest-environment jsdom
/**
 * The shell hands the floating buttons the onboarding float only for a loaded chat of a character whose active
 * onboarding has the floating button on, whether or not the onboarding is done, and opens the layer for the shown chat
 * when the float is tapped. REAL: `ChatShell.svelte`, the onboarding helpers and the layer store. MOCKED: stores, the
 * message list, the floating buttons (a stub that records its props), the composer and the sheets, as in
 * `ChatShell.irisHandle.svelte.test.ts`.
 * Labels: R = regression reproducer (its paired scratch mutant is the evidence for the new prop), G = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { COLD_TRANSFORM_HOOK_MS } from '../../ts/tests/coldTransform.test-helpers'

const captured = vi.hoisted(() => ({
    buttons: null as null | { onboarding?: { char: { chaId: string }, config: { floatingButton?: boolean } } | null, onopenonboarding?: () => void },
}))

vi.mock('../../ts/stores.svelte', async () => {
    const { writable: store } = await import('svelte/store')
    const state = $state({ db: { characters: [] as unknown[] } })
    const selection = $state({ selId: 0 })
    return { DBState: state, selIdState: selection, MobileGUI: store(true), DynamicGUI: store(false), sideBarClosing: store(false), sideBarStore: store(false) }
})
vi.mock('../../ts/process/index.svelte', () => ({ doingChat: writable(false), chatProcessStage: writable(0) }))
vi.mock('../ChatScreens/chatSurface.svelte', () => ({ chatSurface: { hidden: false, closeEpoch: 0 } }))
vi.mock('../../ts/parser/parser.svelte', () => ({ hasher: (value: string) => value, risuChatParser: (value: string) => value, assetRegex: /{{asset:[^}]+}}/g }))
vi.mock('../../ts/parser/chatML', () => ({ parseChatML: () => [] }))
vi.mock('../../lang', () => ({ language: { chatShellMessages: 'Messages', chatShellBack: 'Back', chatShellChoosePersona: 'Choose persona', chatShellThisChat: 'This chat' } }))
vi.mock('./ShellComposer.svelte', () => ({ default: () => ({}) }))
vi.mock('./ShellMessageList.svelte', () => ({ default: () => ({ onScroll: () => {}, anchorNewestBottom: () => {}, jumpToLatest: async () => {} }) }))
vi.mock('./ShellFloatingButtons.svelte', () => ({ default: (_anchor: Comment, props: typeof captured.buttons) => {
    captured.buttons = props
    return {}
} }))
vi.mock('./ShellNotices.svelte', () => ({ default: () => ({}) }))
vi.mock('./ShellSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('./PersonaSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('./PlusSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('./ActionSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('./CustomizeButtonsSheet.svelte', () => ({ default: () => ({}) }))
vi.mock('../../ts/process/composerActions.svelte', () => ({ isComposerBusy: () => false, isComposerBusyIn: () => false, branchAt: vi.fn() }))

import ChatShell from './ChatShell.svelte'
import { DBState } from '../../ts/stores.svelte'
import { coldStorageHeader } from '../../ts/process/coldstorageData'
import { closeOnboardingModal, onboardingModalStore, onboardingModalTarget } from '../../ts/onboardingModal.svelte'
import { resetPageStorageModeForTests } from '../../ts/storage/pageStorageMode'

interface CharShape { chaId: string, type: string, name: string, chatPage: number, chats: Array<Record<string, unknown>>, onboarding?: Record<string, unknown> }

function install(options: { floatingButton?: boolean, first?: string, done?: boolean, type?: string, html?: string } = {}) {
    const character: CharShape = {
        chaId: 'c', type: options.type ?? 'character', name: 'Seraphina', chatPage: 0,
        chats: [{ id: 'chat', message: [{ role: 'char', data: options.first ?? 'hi' }], scriptstate: {}, onboardingDone: options.done }],
        onboarding: { enabled: true, mode: 'html', questions: [], html: options.html ?? '<b>x</b>', floatingButton: options.floatingButton ?? true },
    }
    DBState.db.characters = [character] as unknown as typeof DBState.db.characters
    return character
}

let target: HTMLElement
let app: ReturnType<typeof mount> | undefined

async function mountShell(): Promise<void> {
    target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(ChatShell, { target })
    await vi.waitFor(() => {
        flushSync()
        if (!captured.buttons) throw new Error('waiting for the floating buttons')
    })
}

beforeAll(async () => {
    await import('@lucide/svelte')
    await Promise.all([
        import('./ShellHeader.svelte'),
        import('../ChatScreens/NotificationsOffNotice.svelte'),
        import('./SendFailureCard.svelte'),
        import('../../ts/chatShell/sendFailure.svelte'),
        import('../Setting/settingsRoute'),
        import('./ThisChatSheet.svelte'),
        import('./ChatDeleteConfirm.svelte'),
        import('./JumpSheet.svelte'),
        import('./ReturnChip.svelte'),
        import('./Scrubber.svelte'),
        import('./FindBar.svelte'),
        import('./FindFiltersSheet.svelte'),
        import('./FindResultsSheet.svelte'),
        import('./SwitchFrame.svelte'),
        import('../../ts/chatShell/switchTarget.svelte'),
        import('./TogglesPanel.svelte'),
    ])
}, COLD_TRANSFORM_HOOK_MS)

beforeEach(() => {
    captured.buttons = null
    resetPageStorageModeForTests()
    closeOnboardingModal()
})
afterEach(async () => {
    if (app) await unmount(app).catch(() => {})
    app = undefined
    document.body.replaceChildren()
    closeOnboardingModal()
})

describe('SH2 the onboarding float prop of the shell', () => {
    test('SH2 R: a loaded chat of a character with the floating button hands the float over, and a tap opens the layer for the shown chat', async () => {
        const character = install()
        await mountShell()
        expect(captured.buttons?.onboarding?.char.chaId).toBe('c')
        expect(captured.buttons?.onboarding?.config.floatingButton).toBe(true)
        captured.buttons!.onopenonboarding!()
        flushSync()
        expect(onboardingModalStore.open).toBe(true)
        expect(onboardingModalTarget()?.chaId).toBe('c')
        expect(onboardingModalTarget()?.chat).toBe(DBState.db.characters[0] && (DBState.db.characters[0] as unknown as CharShape).chats[0])
        expect(character.chats).toHaveLength(1)
    })

    test('SH2 R: the float stays after the onboarding is done', async () => {
        install({ done: true })
        await mountShell()
        expect(captured.buttons?.onboarding).toBeTruthy()
    })

    test('SH2 R: a chat that is still a cold-storage pointer gets no float, and a tap opens nothing', async () => {
        install({ first: coldStorageHeader + 'key-1' })
        await mountShell()
        expect(captured.buttons?.onboarding ?? null).toBeNull()
        captured.buttons!.onopenonboarding?.()
        expect(onboardingModalStore.open).toBe(false)
    })

    test('SH2 G: no float without the floating button or for an inactive onboarding', async () => {
        install({ floatingButton: false })
        await mountShell()
        expect(captured.buttons?.onboarding ?? null).toBeNull()
        await unmount(app!)
        app = undefined
        captured.buttons = null
        install({ html: '  ' })
        await mountShell()
        expect(captured.buttons?.onboarding ?? null).toBeNull()
    })
})
