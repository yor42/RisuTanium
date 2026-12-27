// @vitest-environment jsdom
/**
 * The owned suggestion card on its own: the rows it draws from a live read, the Low Level Access line only for a fact that
 * says so, escaped text for every value, and the two buttons wired to the callbacks and disabled while busy.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0, requestSaveNow: () => {} }))

import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import type { IrisCardRead } from 'src/ts/iris/irisCardLive'
import type { IrisOwnedProposal } from 'src/ts/iris/irisOwnedKind'
import { reviewReady, reviewUnlocked } from 'src/ts/iris/irisReview.svelte'
import IrisOwnedCard from './IrisOwnedCard.svelte'

type OwnedRead = Extract<IrisCardRead, { kind: 'live-owned' }>

const settings: IrisOwnedProposal = {
    id: 'o1', tool: 'iris-propose-settings-edit', owner: { k: 'settings' }, ownerName: 'Settings',
    changes: [
        { kind: 'scalar', path: 'temperature', before: { had: true, value: 80 }, after: 90 },
        { kind: 'module', path: 'enabledModules', id: 'M', before: false, after: true },
    ],
}

const readOf = (lowLevel: boolean, name = 'Mod <i>M</i>'): OwnedRead => ({
    kind: 'live-owned', proposal: settings, item: {} as OwnedRead['item'], facts: [{ id: 'M', name, lowLevel }], openable: true,
})

const mounted: object[] = []

function show(read: OwnedRead, over: Partial<{ busy: boolean, applyingAny: boolean, running: boolean }> = {}) {
    const calls = { apply: 0, discard: 0 }
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(IrisOwnedCard, { target, props: { read, busy: false, applyingAny: false, running: false, onapply: () => { calls.apply++ }, ondiscard: () => { calls.discard++ }, ...over } }))
    flushSync()
    return { target, calls }
}

afterEach(async () => {
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
})

describe('the owned card', () => {
    test('a value row and a module row are drawn, the module name is text, and the line shows only for a Low Level Access fact', () => {
        const plain = show(readOf(false)).target
        expect(plain.textContent).toContain(language.iris.settingsCardTitle)
        expect(plain.textContent).toContain(language.temperature)
        expect(plain.textContent).toContain(fillLang(language.iris.settingsModuleOn, { name: 'Mod <i>M</i>' }))
        expect(plain.querySelector('i')).toBeNull()
        expect(plain.querySelectorAll('[data-part="utility-iris-card-owned-lowlevel"]')).toHaveLength(0)
        const flagged = show(readOf(true)).target
        expect(flagged.querySelectorAll('[data-part="utility-iris-card-owned-lowlevel"]')).toHaveLength(1)
        expect(flagged.textContent).toContain(fillLang(language.iris.settingsModuleLowLevelOn, { name: 'Mod <i>M</i>' }))
    })

    test('a switch reads On and Off, a model by its name, and only a model change shows the provider note', () => {
        const note = '[data-part="utility-iris-card-owned-model-note"]'
        const change = (path: string, before: string | boolean, after: string | boolean): OwnedRead => ({
            ...readOf(false), facts: [], proposal: { ...settings, changes: [{ kind: 'scalar', path, before: { had: true, value: before }, after }] } as IrisOwnedProposal,
        })
        const on = show(change('swipe', false, true)).target
        expect(on.textContent).toContain(`${language.iris.proposalBefore}: ${language.iris.listOff}`)
        expect(on.textContent).toContain(`${language.iris.proposalAfter}: ${language.iris.listOn}`)
        expect(on.querySelector(note)).toBeNull()
        const changed = show({ ...change('aiModel', 'old-id', 'new-id'), facts: [{ id: 'new-id', name: 'New <b>model</b>', lowLevel: false }] }).target
        expect(changed.textContent).toContain(`${language.iris.proposalBefore}: old-id`)
        expect(changed.textContent).toContain(`${language.iris.proposalAfter}: New <b>model</b>`)
        expect(changed.querySelector(note)?.textContent).toBe(language.iris.settingsModelNote)
    })

    test('the buttons call back, and are disabled while a run is live or another apply is in flight', () => {
        const { target, calls } = show(readOf(false))
        ;(target.querySelector('[data-part="utility-iris-card-apply"]') as HTMLButtonElement).click()
        ;(target.querySelector('[data-part="utility-iris-card-discard"]') as HTMLButtonElement).click()
        expect(calls).toEqual({ apply: 1, discard: 1 })
        const running = show(readOf(false), { running: true }).target
        expect((running.querySelector('[data-part="utility-iris-card-apply"]') as HTMLButtonElement).disabled).toBe(true)
        expect((running.querySelector('[data-part="utility-iris-card-discard"]') as HTMLButtonElement).disabled).toBe(true)
        const other = show(readOf(false), { applyingAny: true }).target
        expect((other.querySelector('[data-part="utility-iris-card-apply"]') as HTMLButtonElement).disabled).toBe(true)
        expect((other.querySelector('[data-part="utility-iris-card-discard"]') as HTMLButtonElement).disabled).toBe(false)
    })
})

describe('the module card background review (M-T5)', () => {
    const background = (after: string): OwnedRead => ({
        kind: 'live-owned', item: {} as OwnedRead['item'], facts: [], openable: true,
        proposal: {
            id: 'bg-' + after.length, tool: 'iris-propose-module-edit', owner: { k: 'module', id: 'M', cha: 'A' }, ownerName: 'Mod',
            changes: [{ kind: 'field', arg: 'backgroundEmbedding', path: 'backgroundEmbedding', before: { had: false }, after }],
        },
    })

    test('markup is shown as text, never rendered, and the title names the module', () => {
        const target = show(background('<iframe><script>alert(1)</script></iframe>')).target
        expect(target.querySelector('iframe')).toBeNull()
        expect(target.querySelector('script')).toBeNull()
        expect(target.textContent).toContain('<iframe><script>alert(1)</script></iframe>')
        expect(target.textContent).toContain(fillLang(language.iris.moduleCardTitle, { name: 'Mod' }))
    })

    test('a short text unlocks the tick at once and Apply waits for it', () => {
        const read = background('<b>hi</b>')
        const target = show(read).target
        const apply = target.querySelector('[data-part="utility-iris-card-apply"]') as HTMLButtonElement
        expect(apply.disabled).toBe(true)
        expect(reviewUnlocked(read.proposal)).toBe(true)
        const box = target.querySelector('[data-part="iris-background-confirm"] input') as HTMLInputElement
        box.click()
        flushSync()
        expect(reviewReady(read.proposal)).toBe(true)
        expect(apply.disabled).toBe(false)
    })

    test('a long text stays locked until Show more opens the full text', () => {
        const read = background('x'.repeat(1200))
        const target = show(read).target
        const box = target.querySelector('[data-part="iris-background-confirm"] input') as HTMLInputElement
        expect(box.disabled).toBe(true)
        expect(reviewUnlocked(read.proposal)).toBe(false)
        ;(target.querySelector('[data-part="utility-iris-card-owned-toggle"][data-side="after"]') as HTMLButtonElement).click()
        flushSync()
        expect(reviewUnlocked(read.proposal)).toBe(true)
        expect(box.disabled).toBe(false)
    })
})

describe('the preset prompt template card', () => {
    const size = (text: string | null) => ({ chars: (text ?? '').length, lines: text === null ? 0 : 1 })
    const templateRead = (after: string): OwnedRead => ({
        kind: 'live-owned', item: {} as OwnedRead['item'], facts: [], openable: true,
        proposal: {
            id: 'tpl-' + after.length, tool: 'iris-propose-preset-template-edit', owner: { k: 'preset', id: 'P' }, ownerName: 'Preset',
            changes: [{
                kind: 'template', before: [], after: [],
                rows: [{
                    op: 'add', name: '', header: 'Item 1', from: null, to: { n: 1, total: 1, folder: null, top: true, before: null },
                    settings: [{ title: 'text', before: null, after, beforeSize: size(null), afterSize: size(after), afterFull: false }],
                }],
            }],
        },
    })

    test('the item text is shown as text, never rendered, with the operation and the final position', () => {
        const html = '<iframe><script>alert(1)</script></iframe>'
        const target = show(templateRead(html)).target
        expect(target.querySelector('iframe')).toBeNull()
        expect(target.querySelector('script')).toBeNull()
        expect(target.textContent).toContain(html)
        expect(target.textContent).toContain(fillLang(language.iris.listRow, { op: language.iris.listOpAdd, name: 'Item 1' }))
        expect(target.textContent).toContain(fillLang(language.iris.listPosition, { n: 1, total: 1 }))
        expect(target.textContent).toContain(fillLang(language.iris.presetCardTitle, { name: 'Preset' }))
    })

    test('a long text opens collapsed and Show more opens it', () => {
        const target = show(templateRead('y'.repeat(1200))).target
        const text = (): string => target.textContent ?? ''
        expect(text()).not.toContain('y'.repeat(1200))
        ;(target.querySelector('[data-part="utility-iris-card-owned-toggle"][data-side="after"]') as HTMLButtonElement).click()
        flushSync()
        expect(text()).toContain('y'.repeat(1200))
    })
})

describe('#2651 the module card background markup list', () => {
    const background = (after: string): OwnedRead => ({
        kind: 'live-owned', item: {} as OwnedRead['item'], facts: [], openable: true,
        proposal: {
            id: 'mk-' + after.length, tool: 'iris-propose-module-edit', owner: { k: 'module', id: 'M', cha: 'A' }, ownerName: 'Mod',
            changes: [{ kind: 'field', arg: 'backgroundEmbedding', path: 'backgroundEmbedding', before: { had: false }, after }],
        },
    })
    const part = (root: HTMLElement, name: string): HTMLElement | null => root.querySelector(`[data-part="${name}"]`)
    const items = (root: HTMLElement): string[] => Array.from(root.querySelectorAll('[data-part="iris-background-markup-item"]')).map((node) => node.getAttribute('data-class') ?? '')
    const HEX = (text: string): string => Buffer.from(text).toString('hex')

    test('T17 an encoded import lists style, encoded style and CBS, with the joined line and the note, before the tick', () => {
        const target = show(background('<risu-style>' + HEX('@import url(https://host.invalid/x.css); .a{color:red}') + '</risu-style>')).target
        expect(items(target)).toEqual(['style', 'encodedStyle', 'cbs'])
        expect(part(target, 'iris-background-markup-joined')?.textContent).toBe(language.iris.markupModuleJoined)
        expect(part(target, 'iris-background-markup-note')?.textContent).toBe(language.iris.markupShownNote)
        const list = part(target, 'iris-background-markup') as HTMLElement
        const confirm = part(target, 'iris-background-confirm') as HTMLElement
        expect(list.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    test('T17 a plain module background shows the none line and the joined line', () => {
        const target = show(background('<div>Hello</div>')).target
        expect(items(target)).toEqual([])
        expect(part(target, 'iris-background-markup-none')?.textContent).toBe(language.iris.markupNone)
        expect(part(target, 'iris-background-markup-joined')).not.toBeNull()
    })

    test('M19 the list shows language strings only: no part of the proposed text appears inside it', () => {
        const target = show(background('<div class="zqxmarker7" style="color:red">zqxmarker7 {{user}}</div>')).target
        expect(items(target)).toEqual(['style', 'cbs'])
        const list = part(target, 'iris-background-markup') as HTMLElement
        expect(list.textContent).not.toContain('zqxmarker7')
        expect(list.textContent).not.toContain('color:red')
    })

    test('T17 a card with no background change shows no list', () => {
        const target = show(readOf(false)).target
        expect(part(target, 'iris-background-markup')).toBeNull()
    })

    test('T14 the card passes the raw proposed text, so a character the escaped display would show as a code still counts', () => {
        const target = show(background('<a href="java\u000Cscript:x()">y</a>')).target
        expect(items(target)).toEqual(['script'])
    })

    test('T16 guard: the tick and Apply behave the same whatever the list holds', () => {
        const states = (text: string): boolean[] => {
            const read = background(text)
            const target = show(read).target
            const apply = part(target, 'utility-iris-card-apply') as HTMLButtonElement
            const box = part(target, 'iris-background-confirm')?.querySelector('input') as HTMLInputElement
            const seen = [apply.disabled, box.disabled, part(target, 'iris-background-hint') !== null]
            box.click()
            flushSync()
            seen.push(apply.disabled, box.checked, reviewReady(read.proposal))
            return seen
        }
        expect(states('<script>x</script><iframe></iframe><form></form><style></style><img src="https://h.invalid/a.png"><risu-style>00</risu-style>')).toEqual(states('<div>plain</div>'))
        expect(states('<div>plain</div>')).toEqual([true, false, false, false, true, true])
    })
})
