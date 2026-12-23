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
