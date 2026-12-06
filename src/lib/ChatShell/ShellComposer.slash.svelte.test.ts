// @vitest-environment jsdom
/**
 * Slash autocomplete of slash stage S2 through the REAL `ShellComposer.svelte`, the REAL
 * `SlashSuggest.svelte`, the REAL `slashSuggest.ts` and the REAL composer draft store. Mocked: the
 * send/stop actions and lock flags (as in ShellComposer.svelte.test.ts), the module readers and the
 * module loaders (spies that must stay untouched while typing).
 *
 * Test kinds: every row opens the list or reads its attributes through the composer, so each fails
 * on the base (no list exists there); "guard:" rows pass before and after. The R rows that only
 * fail on the base for want of a file are those that assert nothing but the presence of the list
 * (T2.1, T2.4, T2.9 list rows); T2.2's Enter rows fail on the base by an unchanged draft.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import * as drafts from '../../ts/process/composerDrafts.svelte'
import { resetLocalDraftsForTest } from '../../ts/localDrafts'
import { BUILTIN_COMMANDS, type CommandEntry } from '../../ts/process/commandRegistry'

// Each fixture entry is pushed onto the shared built-in list and removed after its test.
const builtins = BUILTIN_COMMANDS as CommandEntry[]

const state = $state({ db: {
    characters: [{ chaId: 'c', name: 'Character', chatPage: 0, chats: [{ id: 'chat', message: [] }], triggerscript: [] as unknown[] }],
    sendWithEnter: true, useAutoTranslateInput: false, translator: '', username: 'User', longPressToPopupEditor: false,
} })
const selection = $state({ selId: 0 })
const popup = $state({ value: '', mode: '', language: '', open: false })
const sendMain = vi.fn(async () => {})
const work = $state({ lockedChats: [] as string[] })
const moduleTriggers = vi.hoisted(() => ({ loaded: [] as unknown[], read: 0 }))
const ensure = vi.hoisted(() => ({
    ensureModulesOrAlert: vi.fn(async () => true),
    ensureModulesForOrigin: vi.fn(async () => {}),
    ensureCurrentModules: vi.fn(async () => true),
    ensureCurrentModulesOrAlert: vi.fn(async () => true),
}))

vi.mock('../../ts/stores.svelte', () => ({ DBState: state, selIdState: selection, popUpEditorStore: popup }))
vi.mock('../../ts/process/index.svelte', () => ({ doingChat: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } } }))
vi.mock('../../ts/process/composerActions.svelte', () => ({ sendMain, abortChat: vi.fn(), stopComposerWorkIn: vi.fn(), isComposerBusy: () => false, isComposerBusyIn: () => false, isComposerLocked: () => work.lockedChats.length > 0, isComposerLockedIn: (target: { chatId: string }) => work.lockedChats.includes(target.chatId), reroll: vi.fn(), updateInputTransateMessage: vi.fn() }))
vi.mock('../../ts/process/chatOrigin', () => ({
    beginWork: vi.fn(),
    originOf: (owner: { chaId: string }, chat: { id: string }) => ({ chaId: owner.chaId, chatId: chat.id }),
    createRunSubject: (origin: unknown) => ({ origin, resolve: () => null }),
    isBusyIn: () => false,
}))
vi.mock('../../ts/process/modules', () => ({ getModuleTriggers: () => { moduleTriggers.read += 1; return moduleTriggers.loaded } }))
vi.mock('../../ts/process/moduleEnsure', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../ts/process/moduleEnsure')>()), ...ensure }))
vi.mock('../../ts/chatShell/stopDelete.svelte', () => ({ isStopDeletePending: () => false }))
vi.mock('../../ts/process/files/multisend', () => ({ postChatFile: vi.fn() }))
vi.mock('../../ts/parser/parser.svelte', () => ({ hasher: (value: string) => value, risuChatParser: (value: string) => value, assetRegex: /{{asset:[^}]+}}/g }))
vi.mock('../../ts/parser/chatML', () => ({ parseChatML: () => [] }))
vi.mock('../ChatScreens/Suggestion.svelte', () => ({ default: () => ({}) }))
vi.mock('../ChatScreens/AssetInput.svelte', () => ({ default: () => ({}) }))
vi.mock('../../lang', async () => {
    const { languageEnglish } = await import('../../lang/en')
    return { language: { ...languageEnglish, asPersona: (name: string) => `as ${name}` } }
})

const CHAT = { chaId: 'c', chatId: 'chat' }

let app: ReturnType<typeof mount> | null = null
let target: HTMLElement | null = null
const added: CommandEntry[] = []

// The dynamic imports of the composer and its slash engine can exceed the default hook timeout when many files run in parallel.
// The list loads its engine on the first slash; loading it here keeps that step to one macrotask.
beforeAll(async () => {
    await import('../../ts/process/slashSuggest')
    await import('../../ts/process/modules')
    await import('../../ts/process/chatOrigin')
}, 60_000)

beforeEach(() => {
    localStorage.clear()
    state.db.characters[0].triggerscript = []
    moduleTriggers.loaded = []
    moduleTriggers.read = 0
})

afterEach(async () => {
    if (app) await unmount(app)
    target?.remove()
    app = null; target = null
    resetLocalDraftsForTest()
    drafts.resetComposerDraftsForTests()
    sendMain.mockClear()
    for (const entry of added.splice(0)) builtins.splice(BUILTIN_COMMANDS.indexOf(entry), 1)
    for (const spy of Object.values(ensure)) spy.mockClear()
    work.lockedChats = []
    vi.unstubAllGlobals()
})

async function show() {
    const { default: ShellComposer } = await import('./ShellComposer.svelte')
    target = document.createElement('div')
    document.body.appendChild(target)
    app = mount(ShellComposer, { target, props: { onplus: vi.fn(), onpersona: vi.fn() } })
    flushSync()
    return target
}

function fieldOf(node: HTMLElement) {
    return node.querySelector<HTMLTextAreaElement>('[data-part="chat-composer-input"]')!
}

function setMode(node: HTMLElement, mode: 'send' | 'newline' | 'auto') {
    const select = node.querySelector<HTMLSelectElement>('[data-part="chat-composer-tools"] select')!
    select.value = mode
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

// Types as the user does: focus, set the value and the caret, then the input event.
async function type(input: HTMLTextAreaElement, text: string, caret = text.length) {
    input.focus()
    input.value = text
    input.setSelectionRange(caret, caret)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    // The list loads its engine the first time the draft holds a slash.
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
}

function press(input: HTMLTextAreaElement, key: string, init: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    input.dispatchEvent(event)
    flushSync()
    return event
}

const options = (node: HTMLElement) => Array.from(node.querySelectorAll<HTMLElement>('[data-part="chat-slash-option"]'))
const optionNames = (node: HTMLElement) => options(node).map((option) => option.querySelector('[data-part="chat-slash-name"]')?.textContent)
const draft = () => drafts.peek(CHAT).messageInput

function fixtureEntry(id: string, overrides: Partial<CommandEntry> = {}): CommandEntry {
    const entry: CommandEntry = { ...BUILTIN_COMMANDS[0], id, names: [id], upstream: false, ...overrides }
    builtins.push(entry)
    added.push(entry)
    return entry
}

function manualTrigger(comment: string) {
    return { comment, type: 'manual', conditions: [], effect: [{ type: 'systemprompt', location: 'historyend', value: 'x' }], lowLevelAccess: false }
}

describe('T2.1 the list follows the draft', () => {
    test('T2.1 typing a slash opens a listbox with data-parts, ranked, the first row selected', async () => {
        const node = await show()
        const input = fieldOf(node)
        expect(node.querySelector('[data-part="chat-slash-list"]')).toBeNull()
        await type(input, '/se')
        expect(node.querySelector('[data-part="chat-slash-list"]')).not.toBeNull()
        expect(node.querySelector('[role="listbox"]')).not.toBeNull()
        expect(optionNames(node)).toEqual(['/setinput', '/send', '/sendas', '/setvar', '/multisend', '/preset'])
        expect(options(node)[0].getAttribute('aria-selected')).toBe('true')
        expect(options(node)[1].getAttribute('aria-selected')).toBe('false')
        expect(options(node)[0].querySelector('[data-part="chat-slash-desc"]')?.textContent).toBe('Replace the draft with the text.')
        expect(node.querySelector('[data-part="chat-slash-count"]')?.getAttribute('aria-live')).toBe('polite')
    })

    test('T2.1 a bare slash lists eight commands; a non-command text, no match and a later caret close it', async () => {
        const node = await show()
        const input = fieldOf(node)
        await type(input, '/')
        expect(options(node)).toHaveLength(8)
        await type(input, 'hello')
        expect(options(node)).toHaveLength(0)
        await type(input, '/zzzz')
        expect(options(node)).toHaveLength(0)
        await type(input, '/echo some text', 12)
        expect(options(node)).toHaveLength(0)
        await type(input, '/echo some text', 3)
        expect(optionNames(node)).toEqual(['/echo'])
    })

    test('T2.1 a locked or taken draft never opens (T2.6 is below); typing writes only the typed value (I11)', async () => {
        const node = await show()
        const input = fieldOf(node)
        await type(input, '/ec')
        expect(draft()).toBe('/ec')
        expect(sendMain).not.toHaveBeenCalled()
    })
})

describe('T2.2 Enter and Tab', () => {
    for (const mode of ['send', 'newline', 'auto'] as const) {
        test(`T2.2 (${mode}) Enter on a partial name accepts it: the draft gets the name and a space, nothing is sent`, async () => {
            const node = await show()
            setMode(node, mode)
            const input = fieldOf(node)
            await type(input, '/ech')
            const event = press(input, 'Enter')
            expect(event.defaultPrevented).toBe(true)
            expect(draft()).toBe('/echo ')
            expect(sendMain).not.toHaveBeenCalled()
        })

        test(`T2.2 (${mode}) Enter on a full name runs the existing Enter handling`, async () => {
            const node = await show()
            setMode(node, mode)
            const input = fieldOf(node)
            await type(input, '/echo')
            const event = press(input, 'Enter')
            expect(draft()).toBe('/echo')
            if (mode === 'send') {
                expect(event.defaultPrevented).toBe(true)
                expect(sendMain).toHaveBeenCalledTimes(1)
            } else {
                // A touch keyboard (or auto without a hardware keyboard) keeps the newline: nothing is prevented or sent.
                expect(event.defaultPrevented).toBe(false)
                expect(sendMain).not.toHaveBeenCalled()
            }
        })

        test(`T2.2 (${mode}) Shift+Enter is never taken by the list`, async () => {
            const node = await show()
            setMode(node, mode)
            const input = fieldOf(node)
            await type(input, '/ech')
            const event = press(input, 'Enter', { shiftKey: true })
            expect(event.defaultPrevented).toBe(false)
            expect(draft()).toBe('/ech')
            expect(sendMain).not.toHaveBeenCalled()
        })
    }

    test('T2.2 Tab accepts the highlighted row even when the token is a full name; Down and Up wrap', async () => {
        const node = await show()
        const input = fieldOf(node)
        await type(input, '/send')
        expect(optionNames(node)).toEqual(['/send', '/sendas', '/multisend'])
        press(input, 'ArrowUp')
        expect(options(node).at(-1)?.getAttribute('aria-selected')).toBe('true')
        press(input, 'ArrowDown')
        expect(options(node)[0].getAttribute('aria-selected')).toBe('true')
        press(input, 'ArrowDown')
        const event = press(input, 'Tab')
        expect(event.defaultPrevented).toBe(true)
        expect(draft()).toBe('/sendas ')
    })

    test('T2.2 Esc closes the list until the token changes', async () => {
        const node = await show()
        const input = fieldOf(node)
        await type(input, '/se')
        const event = press(input, 'Escape')
        expect(event.defaultPrevented).toBe(true)
        expect(options(node)).toHaveLength(0)
        await type(input, '/se')
        expect(options(node)).toHaveLength(0)
        await type(input, '/sen')
        expect(options(node).length).toBeGreaterThan(0)
    })

    test('guard: with the list closed, the keys are untouched and Enter sends as before', async () => {
        const node = await show()
        setMode(node, 'send')
        const input = fieldOf(node)
        await type(input, 'plain text')
        expect(press(input, 'ArrowDown').defaultPrevented).toBe(false)
        expect(press(input, 'Enter').defaultPrevented).toBe(true)
        expect(sendMain).toHaveBeenCalledTimes(1)
    })
})

describe('T2.3 IME composition', () => {
    test('T2.3 nothing is taken or sent while a composition is live, by isComposing or keyCode 229', async () => {
        const node = await show()
        setMode(node, 'send')
        const input = fieldOf(node)
        await type(input, '/ech')
        for (const init of [{ isComposing: true }, { keyCode: 229 }] as KeyboardEventInit[]) {
            for (const key of ['Enter', 'Tab', 'ArrowDown', 'Escape']) {
                const event = press(input, key, init)
                expect(event.defaultPrevented, `${key} ${JSON.stringify(init)}`).toBe(false)
            }
            expect(draft()).toBe('/ech')
            expect(options(node)[0].getAttribute('aria-selected')).toBe('true')
            expect(options(node).length).toBeGreaterThan(0)
        }
        expect(sendMain).not.toHaveBeenCalled()
    })
})

describe('T2.4 aria', () => {
    test('T2.4 the field names the list and its highlighted row only while open', async () => {
        const node = await show()
        const input = fieldOf(node)
        for (const attribute of ['aria-autocomplete', 'aria-controls', 'aria-activedescendant']) expect(input.hasAttribute(attribute)).toBe(false)
        await type(input, '/se')
        const list = node.querySelector('[role="listbox"]')!
        expect(input.getAttribute('aria-autocomplete')).toBe('list')
        expect(input.getAttribute('aria-controls')).toBe(list.id)
        expect(input.getAttribute('aria-activedescendant')).toBe(options(node)[0].id)
        press(input, 'ArrowDown')
        expect(input.getAttribute('aria-activedescendant')).toBe(options(node)[1].id)
        press(input, 'Escape')
        for (const attribute of ['aria-autocomplete', 'aria-controls', 'aria-activedescendant']) expect(input.hasAttribute(attribute)).toBe(false)
    })

    test('T2.4 the count is announced politely with the number of rows', async () => {
        const node = await show()
        await type(fieldOf(node), '/ech')
        expect(node.querySelector('[data-part="chat-slash-count"]')?.textContent).toBe('1 match')
    })
})

describe('T2.5 argument sources', () => {
    test('T2.5 /trigger and a space lists the manual triggers of the character and of the loaded modules; nothing is loaded', async () => {
        state.db.characters[0].triggerscript = [manualTrigger('scene'), { ...manualTrigger('auto'), type: 'start' }, manualTrigger('battle')]
        moduleTriggers.loaded = [manualTrigger('fromModule')]
        const node = await show()
        await type(fieldOf(node), '/trigger ')
        expect(optionNames(node)).toEqual(['scene', 'battle', 'fromModule'])
        expect(moduleTriggers.read).toBeGreaterThan(0)
        for (const [name, spy] of Object.entries(ensure)) expect(spy, name).not.toHaveBeenCalled()
    })

    test('T2.5 a module that is not loaded contributes nothing and no load starts', async () => {
        state.db.characters[0].triggerscript = [manualTrigger('scene')]
        moduleTriggers.loaded = []
        const node = await show()
        const input = fieldOf(node)
        await type(input, '/trigger ')
        expect(optionNames(node)).toEqual(['scene'])
        await type(input, '/trigger sc')
        await type(input, '/tri')
        for (const [name, spy] of Object.entries(ensure)) expect(spy, name).not.toHaveBeenCalled()
    })

    test('T2.5 the argument list narrows as the value is typed, and Enter then runs the existing handling', async () => {
        state.db.characters[0].triggerscript = [manualTrigger('scene'), manualTrigger('battle')]
        const node = await show()
        setMode(node, 'send')
        const input = fieldOf(node)
        await type(input, '/trigger sc')
        expect(optionNames(node)).toEqual(['scene'])
        const event = press(input, 'Enter')
        expect(event.defaultPrevented).toBe(true)
        expect(sendMain).toHaveBeenCalledTimes(1)
        expect(draft()).toBe('/trigger sc')
    })
})

describe('T2.6 locked draft', () => {
    test('T2.6 a locked chat never opens the list, and it opens once the lock lifts', async () => {
        const node = await show()
        const input = fieldOf(node)
        work.lockedChats = ['chat']
        flushSync()
        input.focus()
        drafts.write(CHAT, (record) => { record.messageInput = '/se' })
        flushSync()
        input.setSelectionRange(3, 3)
        input.dispatchEvent(new Event('click', { bubbles: true }))
        flushSync()
        expect(input.readOnly).toBe(true)
        expect(options(node)).toHaveLength(0)
        expect(press(input, 'Tab').defaultPrevented).toBe(false)
        expect(draft()).toBe('/se')
        work.lockedChats = []
        flushSync()
        await new Promise((resolve) => setTimeout(resolve, 0))
        input.setSelectionRange(3, 3)
        input.dispatchEvent(new Event('click', { bubbles: true }))
        flushSync()
        expect(options(node).length).toBeGreaterThan(0)
    })
})

describe('T2.8 a command that cannot run now', () => {
    test('T2.8 the row stays listed, dimmed, with its reason, and accepting inserts the text', async () => {
        fixtureEntry('zz_gated', { available: () => 'slashDescTestLorebook' })
        const node = await show()
        const input = fieldOf(node)
        await type(input, '/zz_g')
        const rows = options(node)
        expect(rows).toHaveLength(1)
        expect(rows[0].className).toContain('opacity-60')
        expect(rows[0].querySelector('[data-part="chat-slash-reason"]')?.textContent).toBe('Show the lorebook entries that are active.')
        rows[0].click()
        flushSync()
        expect(draft()).toBe('/zz_gated ')
        expect(sendMain).not.toHaveBeenCalled()
    })

    test('T2.8 a description that is not a string is not shown', async () => {
        fixtureEntry('zz_custom', { descKey: 'slashSuggestCount' })
        const node = await show()
        await type(fieldOf(node), '/zz_c')
        expect(options(node)).toHaveLength(1)
        expect(node.querySelector('[data-part="chat-slash-desc"]')).toBeNull()
    })
})

describe('T2.9 tap and visibility', () => {
    beforeEach(() => {
        state.db.characters[0].triggerscript = [manualTrigger('scene'), manualTrigger('battle')]
    })

    test('T2.9 a tap on /trigger accepts it and the list reopens on the trigger names; a tap on a name ends it', async () => {
        const node = await show()
        const input = fieldOf(node)
        await type(input, '/tri')
        expect(optionNames(node)).toEqual(['/trigger'])
        const press1 = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
        options(node)[0].dispatchEvent(press1)
        expect(press1.defaultPrevented).toBe(true)
        options(node)[0].click()
        flushSync()
        await tick()
        flushSync()
        expect(draft()).toBe('/trigger ')
        expect(optionNames(node)).toEqual(['scene', 'battle'])
        options(node)[1].click()
        flushSync()
        await tick()
        flushSync()
        expect(draft()).toBe('/trigger battle')
        expect(options(node)).toHaveLength(0)
        expect(sendMain).not.toHaveBeenCalled()
    })

    test('T2.9 a tap on a command without values accepts it and closes', async () => {
        const node = await show()
        await type(fieldOf(node), '/ech')
        options(node)[0].click()
        flushSync()
        await tick()
        flushSync()
        expect(draft()).toBe('/echo ')
        expect(options(node)).toHaveLength(0)
    })

    test('T2.9 the list hides on blur, and the caret leaving the segment', async () => {
        const node = await show()
        const input = fieldOf(node)
        await type(input, '/se')
        expect(options(node).length).toBeGreaterThan(0)
        input.blur()
        flushSync()
        expect(options(node)).toHaveLength(0)
        await type(input, '/echo a | /se')
        expect(options(node).length).toBeGreaterThan(0)
        input.setSelectionRange(8, 8)
        input.dispatchEvent(new Event('click', { bubbles: true }))
        flushSync()
        expect(options(node)).toHaveLength(0)
    })
})
