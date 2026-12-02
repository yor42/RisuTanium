// @vitest-environment jsdom
/**
 * The suggestion card shows the proposal as escaped text: markup stays text, a reordering or invisible character is
 * shown as its code, long values open collapsed, and the link line names the hosts the change adds. The real component
 * is mounted; only the proposal objects are built by hand.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import IrisProposalCard from './IrisProposalCard.svelte'
import type { IrisCard } from 'src/ts/iris/irisSession.svelte'
import type { IrisChange, IrisProposal } from 'src/ts/iris/irisProposal'

type Path = IrisChange['path']

function change(path: Path, after: string, before: string | null = 'old'): IrisChange {
    return Object.freeze({
        kind: 'field' as const, arg: 'description' as const, path, label: 'Field',
        before: before === null ? Object.freeze({ had: false as const }) : Object.freeze({ had: true as const, value: before }),
        after,
        beforeSize: Object.freeze({ chars: before?.length ?? 0, lines: 1 }),
        afterSize: Object.freeze({ chars: after.length, lines: 1 }),
    }) as IrisChange
}

function cardOf(changes: IrisChange[], extra: { hosts?: string[], more?: number, state?: IrisCard['state'], message?: string, name?: string } = {}): IrisCard {
    const proposal: IrisProposal = Object.freeze({
        id: 'p', key: 'dialogue:A', chaId: 'A', characterName: extra.name ?? 'Alice', changes: Object.freeze(changes),
        addedHosts: Object.freeze(extra.hosts ?? []), addedMore: extra.more ?? 0,
    }) as IrisProposal
    return Object.freeze({ proposal, state: extra.state ?? 'pending', message: extra.message ?? '' }) as IrisCard
}

const mounted: object[] = []
let target: HTMLElement

function show(card: IrisCard, running = false, applyingAny = false): HTMLElement {
    target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(IrisProposalCard, { target, props: { card, running, applyingAny, onapply: () => {}, ondiscard: () => {} } }))
    flushSync()
    return target
}

afterEach(async () => {
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
})

describe('the suggestion card', () => {
    test('A14 markup in a value renders as text, never as elements', () => {
        const root = show(cardOf([change('desc', '<img src=x onerror=alert(1)><b>bold</b>')]))
        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('b')).toBeNull()
        expect(root.textContent).toContain('<img src=x onerror=alert(1)><b>bold</b>')
    })

    test('N4 a reordering and an invisible character are shown as their codes', () => {
        const root = show(cardOf([change('desc', 'a\u202Eb\u200Bc')]))
        expect(root.textContent).toContain('a\\u202eb\\u200bc')
        expect(root.textContent).not.toContain('\u202E')
        expect(root.textContent).not.toContain('\u200B')
    })

    test('the character name in the title and the field label are shown escaped, never as raw reordering characters', () => {
        const labelled = { ...change('desc', 'x'), label: 'La\u202Ebel' } as IrisChange
        const root = show(cardOf([labelled], { name: 'Al\u202Eice' }))
        const parts = Array.from(root.querySelectorAll('[data-part="iris-proposal-text"]')).map((node) => node.textContent ?? '')
        expect(parts.some((text) => text.includes('Al\\u202eice'))).toBe(true)
        expect(parts.some((text) => text.includes('La\\u202ebel'))).toBe(true)
        expect(root.textContent).not.toContain('\u202E')
    })

    test('a 5,000-character After is collapsed, keeps its size line, and opens on Show more', () => {
        const root = show(cardOf([change('desc', 'z'.repeat(5000))]))
        expect(root.textContent).toContain('5000')
        expect(root.textContent).not.toContain('z'.repeat(401))
        const toggle = root.querySelector('[data-part="iris-proposal-toggle"]') as HTMLButtonElement
        expect(toggle).not.toBeNull()
        toggle.click()
        flushSync()
        expect(root.textContent).toContain('z'.repeat(5000))
    })

    test('a 401-character background embedding shows its size line and a toggle', () => {
        const root = show(cardOf([change('backgroundHTML', 'b'.repeat(401), null)]))
        expect(root.textContent).toContain('401')
        expect(root.querySelector('[data-part="iris-proposal-toggle"]')).not.toBeNull()
    })

    test('the link line names the hosts, escapes a reordering character, and is absent when empty', () => {
        const none = show(cardOf([change('firstMessageFix', 'hi')]))
        expect(none.querySelector('[data-part="iris-proposal-links"]')).toBeNull()
        const root = show(cardOf([change('firstMessageFix', 'hi')], { hosts: ['x.invalid', 'a\u202Eb.invalid'] }))
        const line = root.querySelector('[data-part="iris-proposal-links"]') as HTMLElement
        expect(line.textContent).toContain('x.invalid')
        expect(line.textContent).toContain('a\\u202eb.invalid')
        expect(line.textContent).not.toContain('\u202E')
        expect(line.textContent).not.toContain('+')
    })

    test('R5-E3 the line is capped in names, not characters: 20 hosts and 5 more end with +5', () => {
        const hosts = Array.from({ length: 20 }, (_, i) => `${'h'.repeat(200)}${i}.invalid`)
        const root = show(cardOf([change('firstMessageFix', 'hi')], { hosts, more: 5 }))
        const text = (root.querySelector('[data-part="iris-proposal-links"]') as HTMLElement).textContent ?? ''
        expect(text.trimEnd().endsWith(', +5')).toBe(true)
        expect(text.length).toBeGreaterThan(4000)
        expect(text).toContain(`${'h'.repeat(200)}19.invalid`)
    })

    test('a pending card offers Apply and Discard; running or another apply disables them', () => {
        const idle = show(cardOf([change('desc', 'new')]))
        expect((idle.querySelector('[data-part="iris-proposal-apply"]') as HTMLButtonElement).disabled).toBe(false)
        expect((idle.querySelector('[data-part="iris-proposal-discard"]') as HTMLButtonElement).disabled).toBe(false)
        const busy = show(cardOf([change('desc', 'new')]), true)
        expect((busy.querySelector('[data-part="iris-proposal-apply"]') as HTMLButtonElement).disabled).toBe(true)
        expect((busy.querySelector('[data-part="iris-proposal-discard"]') as HTMLButtonElement).disabled).toBe(true)
        const other = show(cardOf([change('desc', 'new')]), false, true)
        expect((other.querySelector('[data-part="iris-proposal-apply"]') as HTMLButtonElement).disabled).toBe(true)
    })

    test('an applying card shows Discard and no Apply; a decided card shows its outcome only', () => {
        const applying = show(cardOf([change('desc', 'new')], { state: 'applying' }), true)
        expect(applying.querySelector('[data-part="iris-proposal-apply"]')).toBeNull()
        expect((applying.querySelector('[data-part="iris-proposal-discard"]') as HTMLButtonElement).disabled).toBe(false)
        const done = show(cardOf([change('desc', 'new')], { state: 'refused', message: 'Not applied: x' }))
        expect(done.querySelector('[data-part="iris-proposal-apply"]')).toBeNull()
        expect(done.querySelector('[data-part="iris-proposal-discard"]')).toBeNull()
        expect(done.querySelector('[data-part="iris-proposal-outcome"]')?.textContent).toBe('Not applied: x')
    })
})