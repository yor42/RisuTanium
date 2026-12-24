// @vitest-environment jsdom
/**
 * The suggestion card shows the proposal as escaped text: markup stays text, a reordering or invisible character is
 * shown as its code, long values open collapsed, and the link line names the hosts the change adds. The real component
 * is mounted; only the proposal objects are built by hand.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

import { language } from 'src/lang'
import IrisProposalCard from './IrisProposalCard.svelte'
import type { IrisCard } from 'src/ts/iris/irisCardView'
import type { IrisChange, IrisProposal } from 'src/ts/iris/irisProposal'
import { edgeOf, edgeRatio, hasTouchHeight, lightAndDefault, paintOf, ratio, surfaceOf, textRatio } from './irisSchemeContrast.test-helpers'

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

    test('E4-T14 a background embedding needs the tick, and a long one needs its proposed side opened in full first', () => {
        const part = (root: HTMLElement, name: string): HTMLElement | null => root.querySelector(`[data-part="${name}"]`)
        const apply = (root: HTMLElement): HTMLButtonElement => part(root, 'iris-proposal-apply') as HTMLButtonElement
        const tick = (root: HTMLElement): HTMLInputElement => part(root, 'iris-background-confirm')?.querySelector('input') as HTMLInputElement
        const toggles = (root: HTMLElement): HTMLButtonElement[] => Array.from(root.querySelectorAll('[data-part="iris-proposal-toggle"]'))

        const long = show(cardOf([change('backgroundHTML', '<div>' + 'x'.repeat(600) + '</div>', 'o'.repeat(500))]))
        expect(apply(long).disabled).toBe(true)
        expect(tick(long).disabled).toBe(true)
        expect(part(long, 'iris-background-hint')?.textContent).toContain(language.iris.backgroundConfirmLocked)
        expect(toggles(long)).toHaveLength(2)
        toggles(long)[0].click()
        flushSync()
        expect(tick(long).disabled).toBe(true)
        toggles(long)[1].click()
        flushSync()
        expect(tick(long).disabled).toBe(false)
        expect(part(long, 'iris-background-hint')).toBeNull()
        expect(apply(long).disabled).toBe(true)
        tick(long).click()
        flushSync()
        expect(apply(long).disabled).toBe(false)
        toggles(long)[1].click()
        flushSync()
        expect(tick(long).disabled).toBe(false)
        expect(apply(long).disabled).toBe(false)

        const short = show(cardOf([change('backgroundHTML', '<b>x</b>')]))
        expect(tick(short).disabled).toBe(false)
        expect(apply(short).disabled).toBe(true)
        tick(short).click()
        flushSync()
        expect(apply(short).disabled).toBe(false)

        const plain = show(cardOf([change('desc', 'new')]))
        expect(part(plain, 'iris-background-confirm')).toBeNull()
        expect(apply(plain).disabled).toBe(false)
    })

    test('E4-T13 guard: background markup renders as text, never as elements, on the proposed side', () => {
        const markup = '<iframe src="https://h.invalid/"></iframe><script>x()</script><style>@import url(https://h.invalid/x.css);</style>'
        const root = show(cardOf([change('backgroundHTML', markup + 'p'.repeat(500))]))
        const toggle = root.querySelector('[data-part="iris-proposal-toggle"]') as HTMLButtonElement
        toggle.click()
        flushSync()
        expect(root.querySelector('iframe, script, style')).toBeNull()
        expect(root.textContent).toContain('<iframe')
        expect(root.textContent).toContain('@import')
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

/**
 * The visual pass (#1227). The contrast checks read the rendered class lists through the class-to-scheme mapper against the built-in
 * light and Default schemes (no pack). T5, T6 and T14 fail on the base for the reason named in each test; T7 and the glyph test are
 * compatibility guards for the new Before/After look.
 */
describe('#1227 the card look', () => {
    const SCHEMES = lightAndDefault()
    const sideText = (root: HTMLElement, text: string) => {
        const found = Array.from(root.querySelectorAll('[data-part="iris-proposal-text"]')).filter((el) => el.textContent?.trim() === text)
        expect(found, text).toHaveLength(1)
        return found[0] as HTMLElement
    }

    test('T5 the Apply edge is at least 3:1 against the card in both schemes', () => {
        const root = show(cardOf([change('desc', 'new')]))
        const apply = root.querySelector('[data-part="iris-proposal-apply"]') as HTMLElement
        for (const values of SCHEMES) {
            expect(edgeRatio(values, apply), values.name).toBeGreaterThanOrEqual(3)
        }
        expect(edgeOf(apply)).toBe('borderc')
    })

    test('T6 the link warning is at least 4.5:1 text with a red rule of at least 3:1 in both schemes', () => {
        const root = show(cardOf([change('firstMessageFix', 'hi')], { hosts: ['x.invalid'] }))
        const line = root.querySelector('[data-part="iris-proposal-links"]') as HTMLElement
        for (const values of SCHEMES) {
            expect(textRatio(values, line), values.name).toBeGreaterThanOrEqual(4.5)
            expect(ratio(values, 'draculared', surfaceOf(line)), values.name).toBeGreaterThanOrEqual(3)
        }
        expect(paintOf(line).sideColours).toContain('draculared')
    })

    test('T6 a refused outcome is at least 4.5:1 text with a red rule of at least 3:1 in both schemes', () => {
        const root = show(cardOf([change('desc', 'new')], { state: 'refused', message: 'Not applied: x' }))
        const outcome = root.querySelector('[data-part="iris-proposal-outcome"]') as HTMLElement
        for (const values of SCHEMES) {
            expect(textRatio(values, outcome), values.name).toBeGreaterThanOrEqual(4.5)
            expect(ratio(values, 'draculared', surfaceOf(outcome)), values.name).toBeGreaterThanOrEqual(3)
        }
        expect(paintOf(outcome).sideColours).toContain('draculared')
    })

    test('T7 guard: Before sits on a dashed muted rule and After on a solid rule over a lighter panel', () => {
        const root = show(cardOf([change('desc', 'after text', 'before text')]))
        const before = sideText(root, 'before text')
        const after = sideText(root, 'after text')
        expect(before.getAttribute('class')?.split(/\s+/)).toContain('border-dashed')
        expect(paintOf(before).edgeColour).toBe('textcolor2')
        expect(paintOf(before).fill).toBeNull()
        expect(after.getAttribute('class')?.split(/\s+/)).not.toContain('border-dashed')
        expect(paintOf(after).edgeColour).toBe('borderc')
        expect(paintOf(after).fill).toBe('bgcolor')
    })

    test('T14 Apply, Discard and the Show more toggle are 44 px tall', () => {
        const root = show(cardOf([change('desc', 'z'.repeat(5000))]))
        for (const part of ['iris-proposal-apply', 'iris-proposal-discard', 'iris-proposal-toggle']) {
            expect(hasTouchHeight(root.querySelector(`[data-part="${part}"]`) as HTMLElement), part).toBe(true)
        }
    })

    test('guard: the link line gains only a leading alert glyph and keeps its text as a direct text node', () => {
        const root = show(cardOf([change('firstMessageFix', 'hi')], { hosts: ['x.invalid'] }))
        const line = root.querySelector('[data-part="iris-proposal-links"]') as HTMLElement
        expect(line.firstElementChild?.tagName.toLowerCase()).toBe('svg')
        expect(line.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
        expect(Array.from(line.childNodes).some((node) => node.nodeType === 3 && (node.textContent ?? '').includes('x.invalid'))).toBe(true)
    })
})
/**
 * The background markup list (#2651): what the proposed background text contains, shown before the review tick. The list
 * is information only; the tick, the hint and Apply behave the same whatever it lists.
 */
describe('#2651 the background markup list', () => {
    const part = (root: HTMLElement, name: string): HTMLElement | null => root.querySelector(`[data-part="${name}"]`)
    const items = (root: HTMLElement): string[] => Array.from(root.querySelectorAll('[data-part="iris-background-markup-item"]')).map((node) => node.getAttribute('data-class') ?? '')
    const HEX = (text: string): string => Buffer.from(text).toString('hex')

    test('T15 the items follow the table order and use the language strings, with the fixed note under them', () => {
        const text = '<script>x</script><iframe></iframe><form></form><style></style><img src="https://h.invalid/a.png"><risu-style>00</risu-style>'
        const root = show(cardOf([change('backgroundHTML', text, null)]))
        expect(items(root)).toEqual(['script', 'embed', 'form', 'style', 'address', 'encodedStyle', 'cbs'])
        const labels = Array.from(root.querySelectorAll('[data-part="iris-background-markup-item"]')).map((node) => node.textContent)
        expect(labels).toEqual([
            language.iris.markupScript, language.iris.markupEmbed, language.iris.markupForm, language.iris.markupStyle,
            language.iris.markupAddress, language.iris.markupEncodedStyle, language.iris.markupCbs,
        ])
        const list = part(root, 'iris-background-markup') as HTMLElement
        expect(list.textContent).toContain(language.iris.markupFound)
        expect(part(root, 'iris-background-markup-note')?.textContent).toBe(language.iris.markupShownNote)
        expect(part(root, 'iris-background-markup-none')).toBeNull()
        expect(part(root, 'iris-background-markup-joined')).toBeNull()
        const confirm = part(root, 'iris-background-confirm') as HTMLElement
        expect(list.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    test('T15 a plain background shows the none line and the note, and no item', () => {
        const root = show(cardOf([change('backgroundHTML', '<div class="bg"><p>Hello</p></div>', null)]))
        expect(items(root)).toEqual([])
        expect(part(root, 'iris-background-markup-none')?.textContent).toBe(language.iris.markupNone)
        expect(part(root, 'iris-background-markup-note')?.textContent).toBe(language.iris.markupShownNote)
    })

    test('T15 style code with an address hidden in it never shows the none line', () => {
        const root = show(cardOf([change('backgroundHTML', '<style>.a{background:url(htt/**/ps:h.invalid/a.png)}</style>', null)]))
        expect(items(root)).toEqual(['style'])
        expect(part(root, 'iris-background-markup-none')).toBeNull()
    })

    test('M19 the list shows language strings only: no part of the proposed text appears inside it', () => {
        const root = show(cardOf([change('backgroundHTML', '<div class="zqxmarker7" style="color:red">zqxmarker7 {{user}}</div>', null)]))
        expect(items(root)).toEqual(['style', 'cbs'])
        const list = part(root, 'iris-background-markup') as HTMLElement
        expect(list.textContent).not.toContain('zqxmarker7')
        expect(list.textContent).not.toContain('color:red')
    })

    test('T15 CBS inside an encoded style body lists the CBS item', () => {
        const root = show(cardOf([change('backgroundHTML', '<risu-style>' + HEX('.a::after{content:"{{user}}"}') + '</risu-style>', null)]))
        expect(items(root)).toEqual(['style', 'encodedStyle', 'cbs'])
    })

    test('T15 the list shows on a pending background card only, and the before text is not read', () => {
        const withScriptBefore = show(cardOf([change('backgroundHTML', '<div>plain</div>', '<script>old()</script>')]))
        expect(items(withScriptBefore)).toEqual([])
        expect(part(withScriptBefore, 'iris-background-markup-none')).not.toBeNull()
        const applying = show(cardOf([change('backgroundHTML', '<script>x()</script>', null)], { state: 'applying' }))
        expect(part(applying, 'iris-background-markup')).toBeNull()
        const decided = show(cardOf([change('backgroundHTML', '<script>x()</script>', null)], { state: 'refused', message: 'Not applied: x' }))
        expect(part(decided, 'iris-background-markup')).toBeNull()
        const other = show(cardOf([change('desc', '<script>x()</script>')]))
        expect(part(other, 'iris-background-markup')).toBeNull()
    })

    test('T14 the card passes the raw proposed text, so a character the escaped display would show as a code still counts', () => {
        const root = show(cardOf([change('backgroundHTML', '<a href="java\u000Cscript:x()">y</a>', null)]))
        expect(items(root)).toEqual(['script'])
        const framed = show(cardOf([change('backgroundHTML', '<iframe\u000Csrc="a.html"></iframe>', null)]))
        expect(items(framed)).toEqual(['embed'])
    })

    test('T16 guard: the tick, the hint and Apply behave the same for a background that lists everything and one that lists nothing', () => {
        const everything = '<script>x</script><iframe></iframe><form></form><style></style><img src="https://h.invalid/a.png"><risu-style>00</risu-style>' + 'q'.repeat(500)
        const nothing = '<div>' + 'q'.repeat(500) + '</div>'
        const states = (text: string): boolean[] => {
            const root = show(cardOf([change('backgroundHTML', text, 'o'.repeat(500))]))
            const apply = part(root, 'iris-proposal-apply') as HTMLButtonElement
            const tick = part(root, 'iris-background-confirm')?.querySelector('input') as HTMLInputElement
            const seen: boolean[] = [apply.disabled, tick.disabled, part(root, 'iris-background-hint') !== null]
            ;(root.querySelectorAll('[data-part="iris-proposal-toggle"]')[1] as HTMLButtonElement).click()
            flushSync()
            seen.push(apply.disabled, tick.disabled, part(root, 'iris-background-hint') !== null)
            tick.click()
            flushSync()
            seen.push(apply.disabled, tick.checked)
            return seen
        }
        expect(states(everything)).toEqual(states(nothing))
        expect(states(nothing)).toEqual([true, true, true, true, false, false, false, true])
    })
})
