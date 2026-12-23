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