// @vitest-environment jsdom
/**
 * The onboarding banner of the shell notices: shown for a pending onboarding on a loaded chat, gone once done, never
 * for a group or an inactive onboarding, and held back while the chat is a cold-storage pointer (the loading line shows
 * instead) until the load replaces the pointer. A tap opens the layer for the shown chat. REAL: `ShellNotices.svelte`,
 * the onboarding helpers and the layer store.
 * Labels: R = regression reproducer (its paired scratch mutant is the evidence for the new banner), G = guard.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/stores.svelte', () => {
    const DBState = $state({ db: { characters: [] as unknown[] } })
    const selIdState = $state({ selId: 0 })
    return { DBState, selIdState }
})
vi.mock('../../ts/process/index.svelte', () => ({ doingChat: writable(false) }))
vi.mock('../../ts/process/composerActions.svelte', () => ({ isComposerBusyIn: vi.fn(() => false) }))
vi.mock('../../ts/globalApi.svelte', () => ({ aiLawApplies: vi.fn(() => false) }))
vi.mock('../../ts/process/coldstorage.svelte', async () => {
    const data = await import('../../ts/process/coldstorageData')
    return { coldStorageHeader: data.coldStorageHeader, preLoadChat: vi.fn(() => new Promise(() => {})), retryLegacyColdChatLoad: vi.fn(async () => true) }
})
vi.mock('../../ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../lang', () => ({ language: { loadingChatData: 'Loading chat', aiGenerationWarning: 'AI warning', charOnboardingAvailable: 'Has onboarding', charOnboardingAvailableDesc: 'Pick a few options', errors: { coldStorageLegacyChatRetryButton: 'Retry' } } }))
vi.mock('../ChatScreens/CreatorQuote.svelte', () => ({ default: () => ({}) }))

import ShellNotices from './ShellNotices.svelte'
import { DBState } from '../../ts/stores.svelte'
import { coldStorageHeader } from '../../ts/process/coldstorageData'
import { closeOnboardingModal, onboardingModalStore, onboardingModalTarget } from '../../ts/onboardingModal.svelte'

interface ChatShape { id: string, message: Array<{ role: string, data: string }>, scriptstate: Record<string, string>, onboardingDone?: boolean }

function install(options: { first?: string, done?: boolean, type?: string, enabled?: boolean } = {}): ChatShape {
    const chat: ChatShape = { id: 'chat', message: [{ role: 'char', data: options.first ?? 'hi' }], scriptstate: {}, onboardingDone: options.done }
    DBState.db.characters = [{
        chaId: 'c', type: options.type ?? 'character', name: 'C', chatPage: 0, removedQuotes: true, creatorNotes: '', chats: [chat],
        onboarding: { enabled: options.enabled ?? true, mode: 'html', questions: [], html: '<b>x</b>' },
    }] as unknown as typeof DBState.db.characters
    return chat
}

let target: HTMLElement
let app: ReturnType<typeof mount> | undefined
async function show() {
    target = document.createElement('div')
    app = mount(ShellNotices, { target })
    flushSync()
    await tick()
}
const banner = () => target.querySelector<HTMLButtonElement>('[data-part="chat-onboarding-banner"]')

beforeEach(() => closeOnboardingModal())
afterEach(async () => {
    if (app) await unmount(app).catch(() => {})
    app = undefined
    closeOnboardingModal()
})

describe('SH1 the onboarding banner', () => {
    test('SH1 R: a pending onboarding on a loaded chat shows the banner with its two lines, and a tap opens the layer for that chat', async () => {
        const chat = install()
        await show()
        expect(banner()).not.toBeNull()
        expect(banner()!.textContent).toContain('Has onboarding')
        expect(banner()!.textContent).toContain('Pick a few options')
        banner()!.click()
        expect(onboardingModalStore.open).toBe(true)
        expect(onboardingModalTarget()?.chaId).toBe('c')
        expect(onboardingModalTarget()?.chat).toBe((DBState.db.characters[0] as unknown as { chats: ChatShape[] }).chats[0])
        expect(chat.onboardingDone).toBeUndefined()
    })

    test('SH1 R: a done onboarding shows no banner', async () => {
        install({ done: true })
        await show()
        expect(banner()).toBeNull()
    })

    test('SH1 G: no banner for a group or an inactive onboarding (passes before and after)', async () => {
        install({ type: 'group' })
        await show()
        expect(banner()).toBeNull()
        await unmount(app!)
        install({ enabled: false })
        await show()
        expect(banner()).toBeNull()
    })

    test('SH1 R: a cold-storage pointer shows the loading line and no banner; the banner appears once the pointer is replaced', async () => {
        install({ first: coldStorageHeader + 'key-1' })
        await show()
        expect(target.querySelector('[data-part="chat-cold-loading"]')?.textContent).toBe('Loading chat')
        expect(banner()).toBeNull()
        ;(DBState.db.characters[0] as unknown as { chats: ChatShape[] }).chats[0].message = [{ role: 'char', data: 'loaded' }]
        flushSync()
        await tick()
        expect(banner()).not.toBeNull()
    })
})
