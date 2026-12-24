// @vitest-environment jsdom
/**
 * A card button in the first message redraws the first message in the new chat screen. The page a card shows is chosen in the
 * display pass (editdisplay regex output, a display trigger, a Lua editDisplay listener), so the raw text never changes and only
 * the reload pointers tell the row to parse again.
 *
 * Real: the list, the row, the body, the CBS parser, the sanitizer, the display regex, runTrigger, the Lua engine, the chat
 * surface and every store. Replaced here: `fetch` for the engine's own `/lua/*.lua` files, read from `public`, and the page's base URL. Replaced by the
 * shared Vitest setup: katex, the wasm URL and the rapidcbs init. Clicks are DOM clicks on the rendered button.
 *
 * Labels: R = regression reproducer, G = compatibility guard (passes before and after).
 */
// The app's bundle evaluates its import cycle in one go; Vitest's loader yields between modules, which would let the root effects of
// the stores and the parser run against modules that are still loading. Their microtasks wait until every import below is done.
const load = vi.hoisted(() => {
    const real = globalThis.queueMicrotask
    const held: (() => void)[] = []
    globalThis.queueMicrotask = (task) => { held.push(task) }
    return { done: () => { globalThis.queueMicrotask = real; held.forEach((task) => real(task)) } }
})
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DBState, createSimpleCharacter, selectedCharID, settingsOpen } from 'src/ts/stores.svelte'
import { setDatabase, type character } from 'src/ts/storage/database.svelte'
import { firstMessageOf } from 'src/ts/process/firstMessage'
import { language } from 'src/lang'
import { redrawGuiSoft } from 'src/ts/process/softRedraw'
import { installChatSurface } from 'src/lib/ChatScreens/chatSurface.svelte'
import { clearChatBodyRenderCache } from 'src/lib/ChatScreens/chatBodyRenderCache'
import Chat from 'src/lib/ChatScreens/Chat.svelte'
import ShellMessageList from './ShellMessageList.svelte'

load.done()

type Screen = 'new' | 'classic'
interface Card { firstMessage: string; customscript: object[]; triggerscript: object[]; alternateGreetings?: string[] }

const ONE = 'PAGE-ONE'
const TWO = 'PAGE-TWO'
const pages = (control: string) => `<div class="keep">KEEP</div>{{#if {{equal::{{getvar::page}}::2}}}}<p>${TWO}</p>{{/if}}{{#if {{not_equal::{{getvar::page}}::2}}}}<p>${ONE}</p>{{/if}}${control}`
const viaRegex = (control: string) => ({ firstMessage: '[UI]', customscript: [{ comment: 'ui', in: '\\[UI\\]', out: pages(control), type: 'editdisplay' }] })
const manual = { comment: 'go', type: 'manual', conditions: [], effect: [{ type: 'setvar', operator: '=', var: 'page', value: '2' }] }
const lua = (code: string) => ({ comment: 'lua', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code }] })
const onButton = (extra = '') => lua(`function onButtonClick(id, data)\n setChatVar(id, "page", "2")\n ${extra}\nend`)
const onForm = lua('function onFormSubmit(id, name, meta)\n setChatVar(id, "page", "2")\n reloadDisplay(id)\nend')
const listener = lua(`listenEdit("editDisplay", function(id, data)
  local shown = "${ONE}"
  if getChatVar(id, "page") == "2" then shown = "${TWO}" end
  return (data:gsub("%[UI%]", "<p>" .. shown .. "</p><button risu-btn='n'>Next</button>"))
end)
function onButtonClick(id, data)
  setChatVar(id, "page", "2")
  reloadDisplay(id)
end`)

const BUTTON = '<button risu-btn="n">Next</button>'
const cards: [string, Card][] = [
    ['risu-trigger, regex output', { ...viaRegex('<button risu-trigger="go">Next</button>'), triggerscript: [manual] }],
    ['{{button}}, regex output', { ...viaRegex('{{button::Next::go}}'), triggerscript: [manual] }],
    ['risu-btn with reloadDisplay, regex output', { ...viaRegex(BUTTON), triggerscript: [onButton('reloadDisplay(id)')] }],
    ['risu-form, regex output', { ...viaRegex('<form risu-form="f"><input name="q" value="a"><button type="submit">Next</button></form>'), triggerscript: [onForm] }],
    ['risu-trigger, display trigger', { firstMessage: '[UI]', customscript: [], triggerscript: [manual,
        { comment: 'show', type: 'display', conditions: [], effect: [{ type: 'v2SetDisplayState', valueType: 'value', value: pages('<button risu-trigger="go">Next</button>'), indent: 0 }] }] }],
    ['risu-btn, Lua editDisplay listener', { firstMessage: '[UI]', customscript: [], triggerscript: [listener] }],
]

let app: Record<string, unknown> | undefined
let target: HTMLElement
const openedActions = vi.fn()
const closedActions = vi.fn()

beforeAll(() => {
    const real = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const file = /^\/lua\/([\w.-]+)$/.exec(String(input))
        return file ? new Response(await readFile(resolve('public/lua', file[1]))) : real(input, init)
    })
    // wasmoon's Node loader resolves its own location against the page's base URL, which has to be a file URL.
    const base = document.createElement('base')
    base.href = pathToFileURL(resolve('node_modules/wasmoon/dist') + '/').href
    document.head.appendChild(base)
    Element.prototype.scrollTo ??= (() => {}) as typeof Element.prototype.scrollTo
    installChatSurface()
})
afterEach(async () => {
    settingsOpen.set(false)
    if (app) await unmount(app)
    app = undefined
    target?.remove()
    openedActions.mockClear()
    closedActions.mockClear()
    // A page kept from an earlier test would show before the row's own first parse. The bump also clears the script cache and the row entries.
    clearChatBodyRenderCache()
    redrawGuiSoft()
    selectedCharID.set(-1)
})

const owner = () => DBState.db.characters[0] as character
const storedPage = () => owner().chats[0].scriptstate?.['$page']
const rowOf = (idx: number) => target.querySelector<HTMLElement>(`[data-chat-index="${idx}"]`)
const shown = (idx: number) => rowOf(idx)?.textContent?.match(/PAGE-(ONE|TWO)/g)?.join() ?? ''
const shows = (idx: number, page: string) => vi.waitFor(() => { flushSync(); expect(shown(idx)).toBe(page) }, { timeout: 3000, interval: 10 })
/** Lets a redraw that was asked for run to its end, for the assertions that nothing changed. */
async function settle(): Promise<void> {
    for (let i = 0; i < 15; i++) { flushSync(); await tick(); await new Promise((done) => setTimeout(done, 10)) }
}
function press(idx: number): void {
    const control = rowOf(idx)!.querySelector<HTMLElement>('[risu-btn], [risu-trigger], [risu-form] button')
    expect(control).not.toBeNull()
    control!.click()
}

async function open(screen: Screen, card: Card, replies: string[] = []): Promise<void> {
    setDatabase({ characters: [{
        type: 'character', chaId: 'c1', name: 'Ari', image: '', chatPage: 0, alternateGreetings: [], emotionImages: [], additionalAssets: [], defaultVariables: '', globalLore: [], ...card,
        chats: [{ id: 'room', name: 'r', note: '', localLore: [], fmIndex: -1, message: replies.map((data, i) => ({ role: 'char', data, chatId: `m${i}` })) }],
    }] } as unknown as Parameters<typeof setDatabase>[0])
    selectedCharID.set(0)
    target = document.createElement('div')
    document.body.appendChild(target)
    app = screen === 'new'
        ? mount(ShellMessageList, { target, props: { character: owner(), host: target, onOpenActions: openedActions, onCloseActions: closedActions } })
        : mount(Chat, { target, props: { surface: true, character: createSimpleCharacter(owner()), name: 'Ari', message: firstMessageOf(owner(), owner().chats[0]), role: 'char', idx: -1, firstMessage: true, isLastMemory: false } })
    await shows(-1, card.firstMessage === '[UI]' ? ONE : '')
    await settle()
}

describe('a card button in the first message of a chat with no other message', () => {
    for (const [name, card] of cards) {
        test(`R new screen: ${name}`, async () => {
            await open('new', card)
            press(-1)
            await vi.waitFor(() => expect(storedPage()).toBe('2'), { timeout: 10000 })
            await shows(-1, TWO)
        })
        // The classic row gets its index and class from its own markup, so it is found by the same attribute.
        test(`G classic screen: ${name}`, async () => {
            await open('classic', card)
            press(-1)
            await vi.waitFor(() => expect(storedPage()).toBe('2'), { timeout: 10000 })
            await shows(-1, TWO)
        })
    }
    test('G ordinary row: the same button redraws the row it is in', async () => {
        await open('new', { ...cards[0][1], firstMessage: 'hi' }, ['[UI]'])
        await shows(0, ONE)
        press(0)
        await shows(0, TWO)
    })
})

describe('a redraw after a run that asked for none', () => {
    // The button stores the variable without reloadDisplay, so the script cache still holds the old page; the GUI bump that follows clears the cache and the row entries together, and must still reach the row.
    const card: Card = { ...viaRegex(BUTTON), triggerscript: [onButton()] }
    test('R first message', async () => {
        await open('new', card)
        press(-1)
        await vi.waitFor(() => expect(storedPage()).toBe('2'), { timeout: 10000 })
        await settle()
        redrawGuiSoft()
        await shows(-1, TWO)
    })
    test('R ordinary row', async () => {
        await open('new', { ...card, firstMessage: 'hi' }, ['[UI]'])
        await shows(0, ONE)
        press(0)
        await vi.waitFor(() => expect(storedPage()).toBe('2'), { timeout: 10000 })
        await settle()
        redrawGuiSoft()
        await shows(0, TWO)
    })
})

describe('what a redraw of the first message leaves alone', () => {
    const card = cards[0][1]
    test('G unchanged markup writes no DOM, so a running card animation and an open More actions request survive', async () => {
        await open('new', card)
        const row = rowOf(-1)!
        const keep = row.querySelector('.x-risu-keep')
        expect(keep).not.toBeNull()
        row.querySelector<HTMLButtonElement>(`[aria-label="${language.chatShellMoreActions}"]`)!.click()
        expect(openedActions).toHaveBeenCalledTimes(1)
        redrawGuiSoft()
        await settle()
        expect(rowOf(-1)).toBe(row)
        expect(row.querySelector('.x-risu-keep')).toBe(keep)
        expect(closedActions).not.toHaveBeenCalled()
    })
    test('R the body is never empty while the next page parses, so the list height and scroll position hold', async () => {
        await open('new', card)
        const body = rowOf(-1)!.querySelector('[data-part="chat-message-body"]')!
        const seen: string[] = []
        const observer = new MutationObserver(() => seen.push(shown(-1)))
        observer.observe(body, { childList: true, subtree: true, characterData: true })
        press(-1)
        await shows(-1, TWO)
        observer.disconnect()
        expect(seen.length).toBeGreaterThan(0)
        expect(seen).not.toContain('')
    })
    test('G a redraw asked for while Settings covers the chat waits, and shows once the chat is back', async () => {
        await open('new', card)
        settingsOpen.set(true)
        await settle()
        owner().chats[0].scriptstate = { $page: '2' }
        redrawGuiSoft()
        await settle()
        expect(shown(-1)).toBe(ONE)
        settingsOpen.set(false)
        await shows(-1, TWO)
    })
    test('R an alternate greeting redraws after its own button', async () => {
        await open('new', { ...card, alternateGreetings: ['Second [UI]'] })
        owner().chats[0].fmIndex = 0
        await vi.waitFor(() => { flushSync(); expect(rowOf(-1)!.textContent).toContain('Second') }, { timeout: 3000 })
        await shows(-1, ONE)
        press(-1)
        await shows(-1, TWO)
        expect(owner().chats[0].fmIndex).toBe(0)
    })
})

// jsdom has no layout, so these hold the order the scroll position depends on: a browser can lay out the page while it removes a
// focused node, so focus has to leave the body before the first old node does.
describe('focus on the tapped card button when its message redraws', () => {
    const card = cards[0][1]
    const controlOf = (idx: number) => rowOf(idx)!.querySelector<HTMLElement | SVGElement>('[risu-trigger]')!
    /** Focuses the button as a tap does, clicks it and returns, per focus loss, whether the old body was still whole and alone. */
    async function lossesOf(idx: number): Promise<boolean[]> {
        const control = controlOf(idx)
        const body = control.closest<HTMLElement>('.chattext')!
        const nodes = [...body.childNodes]
        const losses: boolean[] = []
        control.addEventListener('blur', () => losses.push(body.isConnected && target.querySelectorAll('[risu-trigger]').length === 1 && nodes.every((node) => node.parentNode === body)))
        control.focus()
        expect(document.activeElement).toBe(control)
        control.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
        await shows(idx, TWO)
        return losses
    }
    test('R new screen, first message: focus leaves while the old markup is whole', async () => {
        await open('new', card)
        expect(await lossesOf(-1)).toEqual([true])
    })
    test('R new screen, ordinary message: focus leaves while the old markup is whole', async () => {
        await open('new', { ...card, firstMessage: 'hi' }, ['[UI]'])
        await shows(0, ONE)
        expect(await lossesOf(0)).toEqual([true])
    })
    test('R an SVG card control: focus leaves while the old markup is whole', async () => {
        await open('new', { ...viaRegex('<svg><g tabindex="0" risu-trigger="go"><rect width="40" height="40"></rect></g></svg>'), triggerscript: [manual] })
        expect(controlOf(-1)).not.toBeInstanceOf(HTMLElement)
        expect(await lossesOf(-1)).toEqual([true])
    })
    test('R classic screen: focus leaves before the new body is mounted beside the old one', async () => {
        await open('classic', card)
        expect(await lossesOf(-1)).toEqual([true])
    })
    test('G a redraw that changes no markup keeps the focus on the button', async () => {
        await open('new', card)
        const control = controlOf(-1)
        control.focus()
        redrawGuiSoft()
        await settle()
        expect(document.activeElement).toBe(control)
    })
    test('G focus outside the message body stays where it is', async () => {
        await open('new', card)
        const field = document.createElement('textarea')
        target.appendChild(field)
        field.focus()
        press(-1)
        await shows(-1, TWO)
        expect(document.activeElement).toBe(field)
    })
})
