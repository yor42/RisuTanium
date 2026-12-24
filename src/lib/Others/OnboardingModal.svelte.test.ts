// @vitest-environment jsdom
/**
 * The onboarding layer: variables written live in HTML mode and put back on every non-Done exit, a coalesced refresh of
 * the chat behind on a click or change, one further refresh per close, the app-owned exit chip of the full custom layer,
 * Back and Escape, a selected-chat change, and the cold-pointer
 * gate. Real component, real backHandlers, real onboarding helpers; the HTML pipeline (`parseOnboardingHTML`) is a
 * stub that returns the author's HTML, so these rows do not prove the sanitizer.
 *
 * Labels: R = regression reproducer (its paired scratch mutant is the evidence: the modules are new), G = guard.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chat } from 'src/ts/storage/database.svelte'

//#region module mocks

const spies = vi.hoisted(() => ({ parse: vi.fn(), blocked: vi.fn(() => false) }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: { characters: [] as unknown[], templateDefaultVariables: '', hideAllImages: false } })
    return {
        DBState: state,
        ReloadGUIPointer: writable(0),
        selectedCharID: writable(0),
        selIdState: { selId: 0 },
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/gui/colorscheme', () => ({ ColorSchemeTypeStore: writable('dark') }))
vi.mock('src/ts/keyEventBlocked', () => ({ keyEventBlocked: spies.blocked }))
vi.mock('src/ts/parser/parser.svelte', () => ({ parseOnboardingHTML: spies.parse }))
vi.mock('src/ts/storage/database.svelte', () => ({ getCurrentCharacter: vi.fn(() => undefined), getCurrentChat: vi.fn(() => undefined) }))

// The selected chat's variables, as the real helpers read and write them; the modal's own writes bypass these.
vi.mock('src/ts/parser/chatVar.svelte', async () => {
    const { DBState, selectedCharID } = await import('src/ts/stores.svelte')
    const { get: read } = await import('svelte/store')
    const selectedChat = () => {
        const char = (DBState.db.characters as Array<{ chatPage: number, chats: Chat[] }>)[read(selectedCharID)]
        return char?.chats[char.chatPage]
    }
    return {
        getChatVar: (key: string) => {
            const value = selectedChat()?.scriptstate?.['$' + key]
            return value === undefined ? 'null' : String(value)
        },
        setChatVar: (key: string, value: string) => {
            const chat = selectedChat()
            if (chat) {
                chat.scriptstate ??= {}
                chat.scriptstate['$' + key] = value
            }
            return true
        },
    }
})

//#endregion

import { language } from 'src/lang'
import { DBState, ReloadGUIPointer, selectedCharID } from 'src/ts/stores.svelte'
import { dispatchBack, registerBackHandler, resetBackHandlersForTests } from 'src/ts/backHandlers'
import { coldStorageHeader } from 'src/ts/process/coldstorageData'
import { closeOnboardingModal, onboardingModalStore, openOnboardingModal } from 'src/ts/onboardingModal.svelte'
import { SoftRedrawCount } from 'src/ts/process/softRedraw'
import OnboardingModal from './OnboardingModal.svelte'

interface CharShape {
    type: 'character'
    chaId: string
    name: string
    chatPage: number
    chats: Chat[]
    defaultVariables: string
    onboarding: Record<string, unknown>
}

const mageButton = '<button id="mage" risu-change-var-name="class" risu-change-var-value="mage">Mage</button>'
const rogueButton = '<button id="rogue" risu-change-var-name="class" risu-change-var-value="rogue">Rogue</button>'
const toggleButton = '<button id="tag" risu-change-var-name="tags" risu-change-var-value="magic" risu-change-var-mode="toggle">T</button>'

function chatOf(scriptstate: Chat['scriptstate'] | undefined, message = 'hello'): Chat {
    return { id: `chat-${Math.random()}`, message: [{ data: message, role: 'char' }], scriptstate } as unknown as Chat
}

function coldChatOf(scriptstate: Chat['scriptstate'] = {}): Chat {
    return chatOf(scriptstate, coldStorageHeader + 'key-1')
}

function characterOf(chaId: string, onboarding: Record<string, unknown>, chats: Chat[]): CharShape {
    return {
        type: 'character', chaId, name: chaId, chatPage: 0, chats, defaultVariables: '',
        onboarding: { enabled: true, mode: 'html', title: '', description: '', questions: [], html: '', ...onboarding },
    }
}

const chars = () => DBState.db.characters as unknown as CharShape[]

function setCharacters(...list: CharShape[]) {
    DBState.db.characters = list as unknown as typeof DBState.db.characters
}

const htmlOnboarding = (html: string, extra: Record<string, unknown> = {}) => ({ mode: 'html', html, ...extra })
const live = (index = 0, chatIndex = 0) => chars()[index].chats[chatIndex]
const bumps = () => get(ReloadGUIPointer)
const softRedraws = () => get(SoftRedrawCount)

// Runs out the refresh interval, so a pending trailing refresh of the chat behind lands.
async function pastRefreshInterval() {
    await vi.advanceTimersByTimeAsync(300)
    await settle()
}

let host: HTMLElement
let mounted: ReturnType<typeof mount> | null = null
let closedCount = 0

async function settle() {
    for (let i = 0; i < 6; i++) {
        await tick()
        await Promise.resolve()
        flushSync()
    }
}

// Opens the layer as the entry points do: the tapped character and chat first, then the store, then the mount.
async function openFor(chaId: string, chat: Chat, props: Record<string, unknown> = {}) {
    openOnboardingModal(chaId, chat)
    mounted = mount(OnboardingModal, { target: host, props: { onclose: () => { closedCount++; closeOnboardingModal() }, ...props } })
    await settle()
}

const q = (selector: string) => host.querySelector<HTMLElement>(selector)
const click = async (selector: string) => {
    const el = q(selector)
    expect(el, selector).not.toBeNull()
    el!.click()
    await settle()
}
const buttonByText = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    host = document.createElement('div')
    document.body.append(host)
    spies.parse.mockReset()
    spies.parse.mockImplementation(async (html: string) => html)
    spies.blocked.mockReturnValue(false)
    resetBackHandlersForTests()
    selectedCharID.set(0)
    ReloadGUIPointer.set(0)
    SoftRedrawCount.set(0)
    closedCount = 0
    closeOnboardingModal()
})

afterEach(() => {
    if (mounted) {
        unmount(mounted)
        mounted = null
    }
    host.remove()
    resetBackHandlersForTests()
    vi.useRealTimers()
})

describe('form mode', () => {
    const questions = [
        { id: 'q1', title: 'Class', type: 'single', varName: 'class', required: true, options: [{ label: 'Mage', value: 'mage' }] },
    ]
    const formOnboarding = { mode: 'form', questions }

    it('R M-a: Done writes the answers and the done mark with one refresh', async () => {
        setCharacters(characterOf('a', formOnboarding, [chatOf({})]))
        await openFor('a', live())
        await click('button[role="radio"]')
        buttonByText(language.charOnboardingDone)!.click()
        await settle()
        expect(live().scriptstate).toEqual({ $class: 'mage' })
        expect(live().onboardingDone).toBe(true)
        expect(bumps()).toBe(1)
        expect(closedCount).toBe(1)
    })

    it('R M-a: Skip sets done only, applies no answers, one refresh', async () => {
        setCharacters(characterOf('a', formOnboarding, [chatOf({})]))
        await openFor('a', live())
        await click('button[role="radio"]')
        buttonByText(language.charOnboardingSkip)!.click()
        await settle()
        expect(live().scriptstate).toEqual({})
        expect(live().onboardingDone).toBe(true)
        expect(bumps()).toBe(1)
    })

    it('G: a required unanswered question blocks Done', async () => {
        setCharacters(characterOf('a', formOnboarding, [chatOf({})]))
        await openFor('a', live())
        buttonByText(language.charOnboardingDone)!.click()
        await settle()
        expect(live().onboardingDone).toBeUndefined()
        expect(closedCount).toBe(0)
        expect(host.textContent).toContain(language.charOnboardingRequiredMissing)
    })
})

describe('html mode variables', () => {
    it('R M-b: clicks write live; Skip restores and sets done with exactly one further refresh', async () => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton + rogueButton + toggleButton), [chatOf({ $class: 'warrior' })]))
        await openFor('a', live())
        await click('#mage')
        await click('#rogue')
        await click('#tag')
        await pastRefreshInterval()
        expect(live().scriptstate).toEqual({ $class: 'rogue', $tags: '["magic"]' })
        expect(bumps()).toBe(2)
        buttonByText(language.charOnboardingSkip)!.click()
        await settle()
        expect(live().scriptstate).toEqual({ $class: 'warrior' })
        expect(live().onboardingDone).toBe(true)
        expect(bumps()).toBe(3)
        await pastRefreshInterval()
        expect(bumps()).toBe(3)
    })

    it('R M-b: the X and a card close action restore and leave it pending', async () => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton), [chatOf({ $class: 'warrior' })]))
        await openFor('a', live())
        await click('#mage')
        expect(live().scriptstate!.$class).toBe('mage')
        expect(bumps()).toBe(1)
        await click('[data-part="onboarding-close"]')
        expect(live().scriptstate!.$class).toBe('warrior')
        expect(live().onboardingDone).toBeUndefined()
        expect(bumps()).toBe(2)

        unmount(mounted!)
        mounted = null
        setCharacters(characterOf('a', htmlOnboarding(`${mageButton}<button id="x" risu-onboarding-action="close">x</button>`), [chatOf({ $class: 'warrior' })]))
        await openFor('a', live())
        await click('#mage')
        await click('#x')
        expect(live().scriptstate!.$class).toBe('warrior')
        expect(live().onboardingDone).toBeUndefined()
    })

    it('R M-b: Done keeps the written values and later restores do nothing', async () => {
        setCharacters(characterOf('a', htmlOnboarding(`${mageButton}<button id="d" risu-onboarding-action="done">d</button>`), [chatOf({})]))
        await openFor('a', live())
        await click('#mage')
        expect(bumps()).toBe(1)
        await click('#d')
        expect(live().scriptstate).toEqual({ $class: 'mage' })
        expect(live().onboardingDone).toBe(true)
        expect(bumps()).toBe(2)
        unmount(mounted!)
        mounted = null
        expect(live().scriptstate).toEqual({ $class: 'mage' })
        expect(bumps()).toBe(2)
    })

    it('R: unmounting an open layer restores (teardown), once', async () => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton), [chatOf({ $class: 'warrior' })]))
        await openFor('a', live())
        await click('#mage')
        expect(bumps()).toBe(1)
        unmount(mounted!)
        mounted = null
        expect(live().scriptstate!.$class).toBe('warrior')
        expect(live().onboardingDone).toBeUndefined()
        expect(bumps()).toBe(2)
    })

    it('G M-g: preview writes no variable and no done mark, and mounts without a target', async () => {
        const previewChar = characterOf('p', htmlOnboarding(mageButton), [chatOf({ $class: 'warrior' })])
        setCharacters(previewChar)
        mounted = mount(OnboardingModal, { target: host, props: { preview: true, previewChar: previewChar as never, onclose: () => { closedCount++ } } })
        await settle()
        await click('#mage')
        buttonByText(language.charOnboardingSkip)!.click()
        await settle()
        expect(live().scriptstate).toEqual({ $class: 'warrior' })
        expect(live().onboardingDone).toBeUndefined()
        expect(bumps()).toBe(0)
        expect(closedCount).toBe(1)
    })
})

describe('the chat behind an open HTML layer', () => {
    const textInput = '<input id="name" type="text" risu-change-var-name="name">'
    const freeInput = '<input id="free" type="text">'

    const typeInto = async (selector: string, value: string, type: 'input' | 'change') => {
        const el = q(selector) as HTMLInputElement
        el.value = value
        el.dispatchEvent(new Event(type, { bubbles: true }))
        await settle()
    }

    it.each([
        ['popup', false],
        ['full custom', true],
    ])('R: a click in the %s layer refreshes it softly', async (_name, fullCustomHTML) => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton, { fullCustomHTML }), [chatOf({})]))
        await openFor('a', live())
        expect(bumps()).toBe(0)
        await click('#mage')
        expect(bumps()).toBe(1)
        expect(softRedraws()).toBe(1)
    })

    it('R: a change refreshes it; input alone does not', async () => {
        setCharacters(characterOf('a', htmlOnboarding(textInput), [chatOf({})]))
        await openFor('a', live())
        await typeInto('#name', 'Ann', 'input')
        await pastRefreshInterval()
        expect(live().scriptstate).toEqual({ $name: 'Ann' })
        expect(bumps()).toBe(0)
        expect(softRedraws()).toBe(0)
        await typeInto('#name', 'Anna', 'change')
        expect(bumps()).toBe(1)
        expect(softRedraws()).toBe(1)
    })

    it('R: rapid clicks are coalesced and the trailing refresh lands', async () => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton + rogueButton), [chatOf({})]))
        await openFor('a', live())
        await click('#mage')
        await click('#rogue')
        await click('#mage')
        await click('#rogue')
        expect(bumps()).toBe(1)
        await pastRefreshInterval()
        expect(bumps()).toBe(2)
        expect(softRedraws()).toBe(2)
        await pastRefreshInterval()
        expect(bumps()).toBe(2)
    })

    it('R: Skip with a refresh still pending restores and refreshes once more, and nothing follows', async () => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton + rogueButton), [chatOf({ $class: 'warrior' })]))
        await openFor('a', live())
        await click('#mage')
        await click('#rogue')
        expect(bumps()).toBe(1)
        buttonByText(language.charOnboardingSkip)!.click()
        await settle()
        expect(live().scriptstate).toEqual({ $class: 'warrior' })
        expect(bumps()).toBe(2)
        await pastRefreshInterval()
        expect(bumps()).toBe(2)
        expect(softRedraws()).toBe(1)
    })

    it('R: a chat that becomes a cold pointer drops the pending refresh', async () => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton + rogueButton), [chatOf({})]))
        await openFor('a', live())
        await click('#mage')
        await click('#rogue')
        live().message = coldChatOf().message
        await settle()
        await pastRefreshInterval()
        expect(bumps()).toBe(1)
        expect(softRedraws()).toBe(1)
    })

    it('G: preview never refreshes the chat', async () => {
        const previewChar = characterOf('p', htmlOnboarding(mageButton + textInput), [chatOf({})])
        setCharacters(previewChar)
        mounted = mount(OnboardingModal, { target: host, props: { preview: true, previewChar: previewChar as never, onclose: () => { closedCount++ } } })
        await settle()
        await click('#mage')
        await typeInto('#name', 'Ann', 'change')
        await pastRefreshInterval()
        expect(bumps()).toBe(0)
        expect(softRedraws()).toBe(0)
    })

    it('R: the layer keeps its DOM and typed text across the refresh', async () => {
        setCharacters(characterOf('a', htmlOnboarding(freeInput + mageButton), [chatOf({})]))
        await openFor('a', live())
        const input = q('#free') as HTMLInputElement
        const dialog = q('[role="dialog"]')
        input.value = 'typed'
        await click('#mage')
        await pastRefreshInterval()
        expect(softRedraws()).toBe(1)
        expect(q('#free')).toBe(input)
        expect(input.value).toBe('typed')
        expect(q('[role="dialog"]')).toBe(dialog)
    })
})

describe('render failure', () => {
    it('R M-h: a throwing render shows the failure text; Skip, Done and Close stay enabled and Done sets done', async () => {
        spies.parse.mockRejectedValue(new Error('boom'))
        const error = vi.spyOn(console, 'error').mockImplementation(() => {})
        setCharacters(characterOf('a', htmlOnboarding(mageButton), [chatOf({})]))
        await openFor('a', live())
        expect(host.textContent).toContain(language.charOnboardingRenderFailed)
        for (const label of [language.charOnboardingSkip, language.charOnboardingDone]) {
            expect(buttonByText(label)!.disabled).toBe(false)
        }
        expect((q('[data-part="onboarding-close"]') as HTMLButtonElement).disabled).toBe(false)
        buttonByText(language.charOnboardingDone)!.click()
        await settle()
        expect(live().onboardingDone).toBe(true)
        error.mockRestore()
    })
})

describe('full custom layer', () => {
    const doneAction = '<button id="d" risu-onboarding-action="done" style="position:fixed;z-index:99999">d</button>'

    it('R M-c: the chip shows with a card action element, outside .chattext, with no bottom bar; chip Skip is immediate', async () => {
        setCharacters(characterOf('a', htmlOnboarding(`${mageButton}${doneAction}`, { fullCustomHTML: true }), [chatOf({ $class: 'warrior' })]))
        await openFor('a', live())
        const chip = q('[data-part="onboarding-chip"]')
        expect(chip).not.toBeNull()
        expect(q('.chattext')!.contains(chip)).toBe(false)
        expect(q('[data-part="onboarding-bar"]')).toBeNull()
        expect(chip!.textContent).toContain(language.charOnboardingCardLayer)
        const scroller = q('.chattext')!.parentElement!
        expect(scroller.getAttribute('style')).toContain('isolation')
        expect(scroller.getAttribute('style') ?? '').not.toMatch(/contain|transform|filter|will-change/)
        expect(q('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true')
        await click('#mage')
        await click('[data-part="onboarding-chip-skip"]')
        expect(live().scriptstate!.$class).toBe('warrior')
        expect(live().onboardingDone).toBe(true)
        expect(closedCount).toBe(1)
    })

    it('G: without a card action element the bottom bar shows and the chip still offers Close', async () => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton, { fullCustomHTML: true }), [chatOf({})]))
        await openFor('a', live())
        expect(q('[data-part="onboarding-bar"]')).not.toBeNull()
        expect(q('[data-part="onboarding-chip-close"]')).not.toBeNull()
    })
})

describe('Back and Escape', () => {
    const modes: Array<[string, Record<string, unknown>, boolean]> = [
        ['popup', htmlOnboarding(mageButton), false],
        ['full custom', htmlOnboarding(mageButton, { fullCustomHTML: true }), false],
        ['preview', htmlOnboarding(mageButton), true],
    ]

    it.each(modes)('R M-d: Back closes the %s layer only, restores, and a second press is unhandled', async (_name, onboarding, preview) => {
        const earlier = vi.fn(() => false)
        registerBackHandler(earlier)
        const char = characterOf('a', onboarding, [chatOf({ $class: 'warrior' })])
        setCharacters(char)
        if (preview) {
            mounted = mount(OnboardingModal, { target: host, props: { preview: true, previewChar: char as never, onclose: () => { closedCount++ } } })
            await settle()
        } else {
            await openFor('a', live())
            await click('#mage')
        }
        expect(dispatchBack()).toBe(true)
        await settle()
        expect(earlier).not.toHaveBeenCalled()
        expect(closedCount).toBe(1)
        expect(live().scriptstate!.$class).toBe('warrior')
        expect(live().onboardingDone).toBeUndefined()
        expect(dispatchBack()).toBe(false)
        expect(earlier).toHaveBeenCalledTimes(1)
    })

    it('R M-e: Escape closes unless the key event is blocked', async () => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton), [chatOf({ $class: 'warrior' })]))
        await openFor('a', live())
        await click('#mage')
        spies.blocked.mockReturnValue(true)
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await settle()
        expect(closedCount).toBe(0)
        expect(live().scriptstate!.$class).toBe('mage')
        spies.blocked.mockReturnValue(false)
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        await settle()
        expect(closedCount).toBe(1)
        expect(live().scriptstate!.$class).toBe('warrior')
    })
})

describe('selected chat changes', () => {
    it('R M-f(1): a chatPage change closes HTML mode, restores the original chat and leaves it pending', async () => {
        const alert = vi.fn()
        window.addEventListener('alert', alert)
        setCharacters(characterOf('a', htmlOnboarding(mageButton), [chatOf({ $class: 'warrior' }), chatOf({ $class: 'second' })]))
        await openFor('a', live(0, 0))
        await click('#mage')
        ;chars()[0].chatPage = 1
        await settle()
        expect(closedCount).toBe(1)
        expect(live(0, 0).scriptstate!.$class).toBe('warrior')
        expect(live(0, 0).onboardingDone).toBeUndefined()
        expect(live(0, 1).scriptstate!.$class).toBe('second')
        expect(live(0, 1).onboardingDone).toBeUndefined()
        expect(alert).not.toHaveBeenCalled()
        window.removeEventListener('alert', alert)
    })

    it('R M-f(2): form mode closes on a chat change and writes nothing', async () => {
        const questions = [{ id: 'q1', title: 'Class', type: 'single', varName: 'class', options: [{ label: 'Mage', value: 'mage' }] }]
        setCharacters(characterOf('a', { mode: 'form', questions }, [chatOf({}), chatOf({})]))
        await openFor('a', live(0, 0))
        await click('button[role="radio"]')
        ;chars()[0].chatPage = 1
        await settle()
        expect(closedCount).toBe(1)
        expect(live(0, 0).scriptstate).toEqual({})
        expect(live(0, 0).onboardingDone).toBeUndefined()
        expect(live(0, 1).scriptstate).toEqual({})
    })

    it('G M-f(3): the preview stays open on a chat change', async () => {
        const char = characterOf('a', htmlOnboarding(mageButton), [chatOf({}), chatOf({})])
        setCharacters(char)
        mounted = mount(OnboardingModal, { target: host, props: { preview: true, previewChar: char as never, onclose: () => { closedCount++ } } })
        await settle()
        ;chars()[0].chatPage = 1
        await settle()
        expect(closedCount).toBe(0)
    })

    it('R M-f(4): switching to a second character closes the layer; the first is restored, the second never parsed', async () => {
        setCharacters(
            characterOf('a', htmlOnboarding(mageButton), [chatOf({ $class: 'warrior' })]),
            characterOf('b', htmlOnboarding(rogueButton), [chatOf({ $class: 'b0' })]),
        )
        await openFor('a', live(0))
        await click('#mage')
        spies.parse.mockClear()
        selectedCharID.set(1)
        await settle()
        expect(closedCount).toBe(1)
        expect(live(0).scriptstate!.$class).toBe('warrior')
        expect(live(0).onboardingDone).toBeUndefined()
        expect(live(1).scriptstate!.$class).toBe('b0')
        expect(live(1).onboardingDone).toBeUndefined()
        expect(spies.parse).not.toHaveBeenCalled()
    })

    it('R M-f(5): the current chat replaced by an id-less chat at the same index closes the layer', async () => {
        // Both chats carry no id, as chats of older saves do, so only object identity tells them apart.
        const idless = { message: [{ data: 'hello', role: 'char' }], scriptstate: { $class: 'warrior' } } as unknown as Chat
        setCharacters(characterOf('a', htmlOnboarding(mageButton), [idless]))
        const original = live(0)
        await openFor('a', original)
        await click('#mage')
        const replacement = { message: [{ data: 'hello', role: 'char' }], scriptstate: {} } as unknown as Chat
        ;chars()[0].chats[0] = replacement
        await settle()
        expect(closedCount).toBe(1)
        expect(original.scriptstate!.$class).toBe('warrior')
    })

    it('R A6: a selection switched between the tap and the mount closes the layer without touching the new chat', async () => {
        setCharacters(
            characterOf('a', htmlOnboarding(mageButton), [chatOf({ $class: 'warrior' })]),
            characterOf('b', htmlOnboarding(rogueButton), [chatOf({ $class: 'b0' })]),
        )
        openOnboardingModal('a', live(0))
        selectedCharID.set(1)
        mounted = mount(OnboardingModal, { target: host, props: { onclose: () => { closedCount++; closeOnboardingModal() } } })
        await settle()
        expect(closedCount).toBe(1)
        expect(live(0).scriptstate!.$class).toBe('warrior')
        expect(live(1).scriptstate!.$class).toBe('b0')
        expect(live(1).onboardingDone).toBeUndefined()
        expect(spies.parse).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ chaId: 'b' }))
    })
})

describe('cold-storage pointer', () => {
    it('R M-i(1): a modal on a cold chat shows the loading line, parses nothing, offers only Close and writes nothing', async () => {
        const cold = coldChatOf({})
        setCharacters(characterOf('a', htmlOnboarding(mageButton), [cold]))
        await openFor('a', live())
        expect(host.textContent).toContain(language.loadingChatData)
        expect(q('[role="status"]')).not.toBeNull()
        expect(spies.parse).not.toHaveBeenCalled()
        expect(buttonByText(language.charOnboardingSkip)).toBeUndefined()
        expect(buttonByText(language.charOnboardingDone)).toBeUndefined()
        await click('[data-part="onboarding-close"]')
        expect(closedCount).toBe(1)
        expect(live().onboardingDone).toBeUndefined()
        expect(live().scriptstate).toEqual({})
        expect(bumps()).toBe(0)
    })

    it('R M-i(2): after the load the layer starts on the real variables and a close restores them', async () => {
        const cold = coldChatOf({})
        setCharacters(characterOf('a', htmlOnboarding(mageButton), [cold]))
        await openFor('a', live())
        expect(spies.parse).not.toHaveBeenCalled()
        // The load, as preLoadChat does it on the same chat: replace the message, assign the stored scriptstate.
        live().message = [{ data: 'hello', role: 'char' }] as Chat['message']
        live().scriptstate = { $x: 'orig', $class: 'warrior' }
        await settle()
        expect(spies.parse).toHaveBeenCalled()
        await click('#mage')
        expect(live().scriptstate!.$class).toBe('mage')
        await click('[data-part="onboarding-close"]')
        expect(live().scriptstate).toEqual({ $x: 'orig', $class: 'warrior' })
    })

    it('R M-i(3): a form on a cold chat offers no Done and reads the real answers after the load', async () => {
        const questions = [{ id: 'q1', title: 'Class', type: 'single', varName: 'class', options: [{ label: 'Mage', value: 'mage' }] }]
        setCharacters(characterOf('a', { mode: 'form', questions }, [coldChatOf({})]))
        await openFor('a', live())
        expect(buttonByText(language.charOnboardingDone)).toBeUndefined()
        live().message = [{ data: 'hello', role: 'char' }] as Chat['message']
        live().scriptstate = { $class: 'mage' }
        await settle()
        expect(buttonByText(language.charOnboardingDone)).not.toBeUndefined()
        expect(q('button[role="radio"]')!.getAttribute('aria-checked')).toBe('true')
    })

    it('G: full custom on a cold chat shows the loading line and a Close-only chip', async () => {
        setCharacters(characterOf('a', htmlOnboarding(mageButton, { fullCustomHTML: true }), [coldChatOf({})]))
        await openFor('a', live())
        expect(host.textContent).toContain(language.loadingChatData)
        expect(q('[data-part="onboarding-chip-skip"]')).toBeNull()
        expect(q('[data-part="onboarding-chip-close"]')).not.toBeNull()
    })
})

describe('store', () => {
  it('G: opening records the tap and closing clears it', () => {
    openOnboardingModal('a', chatOf({}))
    expect(onboardingModalStore.open).toBe(true)
    closeOnboardingModal()
    expect(onboardingModalStore.open).toBe(false)
  })
})
