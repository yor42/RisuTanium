// @vitest-environment jsdom

/**
 * The preview sheet of "Update from file" (`CardUpdateSheet.svelte`), mounted for real in jsdom on plain summaries.
 * The sheet knows nothing about the live character: everything it shows comes from the props the flow computes once.
 *
 * Labels: (RR) a regression reproducer, each against the named mutant of the sheet (the sheet is new, so no earlier
 * build exists to run it against; every RR was broken by a scratch mutant and failed, see the stage report); (CG) a
 * compatibility guard.
 *
 * MOCKED: `getCharImage` only (a portrait lookup would need the asset store). `src/lang` and `fillLang` are real.
 * FIXTURE: the summaries are written by hand in the shape `summarizeUpdate` returns; the producer-built summaries of real
 * cards are asserted through the sheet in `src/ts/cardUpdateFlow.svelte.test.ts`.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ images: new Map<string, string>(), getCharImage: vi.fn() }))

vi.mock('src/ts/characters', () => ({ getCharImage: h.getCharImage }))

import { language } from 'src/lang'
import CardUpdateSheet from './CardUpdateSheet.svelte'
import type { CardCarriage, CardUpdateSectionId, CardUpdateSummary } from 'src/ts/cardUpdate'

const IDS: { id: CardUpdateSectionId, flag: boolean }[] = [
    { id: 'name', flag: false }, { id: 'core', flag: false }, { id: 'prompts', flag: false }, { id: 'greetings', flag: false },
    { id: 'examples', flag: false }, { id: 'creator', flag: false }, { id: 'lore', flag: true }, { id: 'regex', flag: true },
    { id: 'triggers', flag: true }, { id: 'look', flag: false }, { id: 'advanced', flag: false },
]

type Row = Partial<CardUpdateSummary['sections'][number]>

/** A summary of an all-offered, nothing-changed card; `rows` overrides single sections. */
function summaryOf(rows: Partial<Record<CardUpdateSectionId, Row>> = {}, over: Partial<CardUpdateSummary> = {}): CardUpdateSummary {
    return {
        sections: IDS.map(({ id, flag }) => ({ id, flag, offered: true, changed: false, entryCount: 0, removeCount: 0, ...rows[id] })),
        anyChange: false, nameMismatch: false, versionOld: null, versionNew: null, greetingsChanged: false, imageNew: false,
        ...over,
    }
}

const V2: CardCarriage = { format: 'v2', risuExt: true, v3Assets: false, module: false, genData: false }

type Callbacks = { updated: CardUpdateSectionId[][], cancelled: number }
let mounted: ReturnType<typeof mount> | null = null

function show(summary: CardUpdateSummary, over: { carriage?: CardCarriage, targetName?: string, incomingName?: string, oldImage?: string, newImage?: string, postHistoryIgnored?: boolean } = {}): Callbacks {
    const calls: Callbacks = { updated: [], cancelled: 0 }
    mounted = mount(CardUpdateSheet, {
        target: document.body,
        props: {
            targetName: 'Ann', incomingName: 'Ann', summary, carriage: V2, oldImage: '', newImage: '', postHistoryIgnored: false, ...over,
            onupdate: (sections: CardUpdateSectionId[]) => { calls.updated.push(sections) },
            oncancel: () => { calls.cancelled++ },
        },
    })
    flushSync()
    return calls
}

async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
        await Promise.resolve()
        flushSync()
    }
}

const row = (id: CardUpdateSectionId): HTMLElement => document.querySelector(`[data-part="card-update-section"][data-section="${id}"]`) as HTMLElement
const box = (id: CardUpdateSectionId): HTMLInputElement => row(id).querySelector('input[type="checkbox"]') as HTMLInputElement
const part = (name: string): HTMLElement | null => document.querySelector(`[data-part="${name}"]`)
const apply = (): HTMLButtonElement => part('card-update-apply') as HTMLButtonElement
function tick(id: CardUpdateSectionId, on: boolean): void {
    box(id).checked = on
    box(id).dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

beforeEach(() => {
    h.getCharImage.mockReset()
    h.getCharImage.mockImplementation(async (location: string) => h.images.get(location) ?? null)
    h.images.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    if (mounted) {
        void unmount(mounted)
        mounted = null
    }
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

describe('defaults, flags and disabled reasons', () => {
    // T18. RR vs M23 (an offered changed section not ticked by default; a flag note missing) and M39 (a field offered
    // where the card has no settings: the reason row missing).
    test('(RR M23) an offered section that changed is ticked, an unchanged one is not, and a section the card cannot carry is disabled with its reason', () => {
        show(summaryOf({
            name: { changed: true, entryCount: 1 },
            lore: { changed: true, entryCount: 2 },
            core: {},
            look: { offered: false, reason: 'format' },
            advanced: { offered: false, reason: 'noRisuSettings' },
        }))
        expect(box('name').checked).toBe(true)
        expect(box('lore').checked).toBe(true)
        expect(box('core').checked).toBe(false)
        expect(box('core').disabled).toBe(false)
        for (const id of ['look', 'advanced'] as const) {
            expect(box(id).disabled).toBe(true)
            expect(box(id).checked).toBe(false)
        }
        expect(row('look').querySelector('[data-part="card-update-section-reason"]')!.textContent).toBe(language.cardUpdate.disabledFormat)
        expect(row('advanced').querySelector('[data-part="card-update-section-reason"]')!.textContent).toBe(language.cardUpdate.disabledNoRisuSettings)
        expect(row('name').querySelector('[data-part="card-update-section-reason"]')).toBeNull()
        expect(row('name').querySelector('[data-part="card-update-section-count"]')!.textContent).toBe(language.cardUpdate.changedCount(1))
        expect(row('lore').querySelector('[data-part="card-update-section-count"]')!.textContent).toBe(language.cardUpdate.changedCount(2))
        expect(row('core').querySelector('[data-part="card-update-section-count"]')!.textContent).toBe(language.cardUpdate.unchanged)
        // A disabled section shows no change count: the card has nothing to compare there.
        expect(row('look').querySelector('[data-part="card-update-section-count"]')).toBeNull()
    })

    test('(RR M23) the "may contain your additions" note is on the lore, regex and triggers rows only', () => {
        show(summaryOf())
        const flagged = IDS.filter(({ id }) => row(id).querySelector('[data-part="card-update-section-flag"]')).map(({ id }) => id)
        expect(flagged).toEqual(['lore', 'regex', 'triggers'])
        expect(row('lore').querySelector('[data-part="card-update-section-flag"]')!.textContent).toBe(language.cardUpdate.flagNote)
    })

    test('(RR) Update sends exactly the ticked sections, in list order, and a section the user unticked is left out', () => {
        const calls = show(summaryOf({ name: { changed: true, entryCount: 1 }, core: { changed: true, entryCount: 3 }, lore: { changed: true, entryCount: 1 } }))
        tick('core', false)
        apply().click()
        expect(calls.updated).toEqual([['name', 'lore']])
    })

    test('(RR) a ticked unchanged section goes along with the changed ones; the sheet does not drop what the user chose', () => {
        const calls = show(summaryOf({ name: { changed: true, entryCount: 1 } }))
        tick('core', true)
        apply().click()
        expect(calls.updated).toEqual([['name', 'core']])
    })

    test('(CG) the module note shows only for a card that carries a module', () => {
        show(summaryOf())
        expect(part('card-update-module-note')).toBeNull()
        void unmount(mounted!)
        mounted = null
        document.body.innerHTML = ''
        show(summaryOf(), { carriage: { ...V2, module: true } })
        expect(part('card-update-module-note')!.textContent).toBe(language.cardUpdate.moduleNote)
    })

    test('(RR) the post-history note shows for an old-format card whose instructions are ignored, and for no other', () => {
        show(summaryOf(), { carriage: { ...V2, format: 'old', risuExt: false }, postHistoryIgnored: true })
        expect(part('card-update-posthistory-note')!.textContent).toBe(language.cardUpdate.postHistoryNote)
        void unmount(mounted!)
        mounted = null
        document.body.innerHTML = ''
        show(summaryOf(), { carriage: { ...V2, format: 'old', risuExt: false }, postHistoryIgnored: false })
        expect(part('card-update-posthistory-note')).toBeNull()
        void unmount(mounted!)
        mounted = null
        document.body.innerHTML = ''
        show(summaryOf(), { carriage: V2, postHistoryIgnored: true })
        expect(part('card-update-posthistory-note')).toBeNull()
    })
})

describe('Update is disabled without a changed ticked section', () => {
    // T20. RR vs M29 (enabled with no changed ticked section) and M26 (an identical card summarised as changed, asserted
    // through the real summary in the flow test).
    test('(RR M29) a card with nothing changed has Update disabled, and a click calls nothing', () => {
        const calls = show(summaryOf())
        expect(apply().disabled).toBe(true)
        apply().click()
        expect(calls.updated).toEqual([])
    })

    test('(RR M29) unticking the only changed section disables Update; ticking an unchanged one does not enable it', () => {
        const calls = show(summaryOf({ name: { changed: true, entryCount: 1 } }))
        expect(apply().disabled).toBe(false)
        tick('name', false)
        expect(apply().disabled).toBe(true)
        tick('core', true)
        expect(apply().disabled).toBe(true)
        apply().click()
        expect(calls.updated).toEqual([])
        tick('name', true)
        expect(apply().disabled).toBe(false)
    })

    test('(RR M29) a changed section that is not offered never enables Update', () => {
        show(summaryOf({ look: { offered: false, reason: 'format', changed: true, entryCount: 1 } }))
        expect(apply().disabled).toBe(true)
    })

    test('(RR) nothing new for any offered section says why Update is off; a changed section hides the hint', () => {
        show(summaryOf())
        expect(part('card-update-nothing-new')?.textContent).toBe(language.cardUpdate.nothingNew)
        unmount(mounted!)
        mounted = null
        show(summaryOf({ name: { changed: true, entryCount: 1 } }))
        expect(part('card-update-nothing-new')).toBeNull()
    })

    test('(RR) Cancel and Update sit outside the scrolling body, so they stay reachable; the body scrolls', () => {
        show(summaryOf({ name: { changed: true, entryCount: 1 } }))
        const body = part('card-update-body') as HTMLElement
        const actions = part('card-update-actions') as HTMLElement
        expect(body.contains(apply())).toBe(false)
        expect(actions.contains(apply())).toBe(true)
        expect(actions.contains(part('card-update-cancel'))).toBe(true)
        expect(body.className).toContain('overflow-y-auto')
        expect(body.contains(row('name'))).toBe(true)
    })

    test('(RR) opening focuses Cancel without scrolling the body', () => {
        const focus = vi.spyOn(HTMLElement.prototype, 'focus')
        show(summaryOf({ name: { changed: true, entryCount: 1 } }))
        expect(focus).toHaveBeenCalledWith({ preventScroll: true })
        expect(document.activeElement).toBe(part('card-update-cancel'))
        focus.mockRestore()
    })

    test('(RR) a section checkbox is a 24 px target inside a label row at least 44 px high', () => {
        show(summaryOf({ name: { changed: true, entryCount: 1 } }))
        expect(box('name').className).toContain('size-6')
        expect(box('name').closest('label')?.className).toContain('min-h-11')
    })

    test('(CG) Cancel and Escape both cancel, and neither updates', () => {
        const calls = show(summaryOf({ name: { changed: true, entryCount: 1 } }))
        ;(part('card-update-cancel') as HTMLButtonElement).click()
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        expect(calls.cancelled).toBe(2)
        expect(calls.updated).toEqual([])
    })
})

describe('warnings', () => {
    // T21. RR vs M30 (the greetings warning missing).
    test('(RR M30) the greetings warning shows when the greetings change and is absent when they do not', () => {
        show(summaryOf({ greetings: { changed: true, entryCount: 1 } }, { greetingsChanged: true }))
        expect(part('card-update-greetings-warning')!.textContent).toBe(language.cardUpdate.greetingsWarning)
        void unmount(mounted!)
        mounted = null
        document.body.innerHTML = ''
        show(summaryOf({ greetings: { changed: false } }, { greetingsChanged: false }))
        expect(part('card-update-greetings-warning')).toBeNull()
    })

    // T22. RR vs M31 (a name mismatch blocks).
    test('(RR M31) a name mismatch warns, shows both names side by side, and Update stays enabled', () => {
        const calls = show(summaryOf({ name: { changed: true, entryCount: 1 } }, { nameMismatch: true }), { targetName: 'Ann', incomingName: 'Bob' })
        expect(part('card-update-name-mismatch')!.textContent).toBe(language.cardUpdate.nameMismatch)
        expect(part('card-update-name-old')!.textContent).toBe('Ann')
        expect(part('card-update-name-new')!.textContent).toBe('Bob')
        expect(apply().disabled).toBe(false)
        apply().click()
        expect(calls.updated).toEqual([['name']])
    })

    test('(CG) no mismatch, no warning', () => {
        show(summaryOf())
        expect(part('card-update-name-mismatch')).toBeNull()
    })

    test('(CG) the version line names both versions, and "no version" stands in for an empty one', () => {
        show(summaryOf({}, { versionOld: '1.0', versionNew: '' }))
        expect(part('card-update-version')!.textContent).toBe(`Version: 1.0 to ${language.cardUpdate.noVersion}`)
    })
})

describe('will remove N', () => {
    // T23. RR vs M27 (an emptied list not counted). The producer-built v3 case (assets [] / only the icon, MC-7411) runs
    // through the real summary in `cardUpdateFlow.svelte.test.ts`.
    test('(RR M27) a section that removes items says how many, singular and plural, and one that removes none says nothing', () => {
        show(summaryOf({ look: { changed: true, entryCount: 2, removeCount: 3 }, lore: { changed: true, entryCount: 1, removeCount: 1 }, core: { changed: true, entryCount: 1, removeCount: 0 } }))
        expect(row('look').querySelector('[data-part="card-update-section-remove"]')!.textContent).toBe(language.cardUpdate.willRemove(3))
        expect(row('lore').querySelector('[data-part="card-update-section-remove"]')!.textContent).toBe(language.cardUpdate.willRemove(1))
        expect(row('core').querySelector('[data-part="card-update-section-remove"]')).toBeNull()
        expect(language.cardUpdate.willRemove(3)).not.toBe(language.cardUpdate.willRemove(1))
    })

    test('(RR M27) a disabled section shows its reason and no removal line', () => {
        show(summaryOf({ look: { offered: false, reason: 'format', removeCount: 2 } }))
        expect(row('look').querySelector('[data-part="card-update-section-remove"]')).toBeNull()
    })
})

describe('card text is only ever text', () => {
    // T26. RR vs M34 (card text through `{@html}`); jsdom parses an injected `<img>` into a real element, so the base
    // with `{@html}` creates the element and fails the assertions below.
    const HOSTILE = '<img src=x onerror="document.body.dataset.pwned=1">'

    test('(RR M34) a name carrying markup is shown literally and creates no element', () => {
        show(summaryOf({ name: { changed: true, entryCount: 1 } }, { nameMismatch: true }), { targetName: HOSTILE, incomingName: `<b>bold</b>${HOSTILE}` })
        expect(part('card-update-name-old')!.textContent).toBe(HOSTILE)
        expect(part('card-update-name-new')!.textContent).toBe(`<b>bold</b>${HOSTILE}`)
        expect(document.querySelector('[data-part="card-update-sheet"] img[src="x"]')).toBeNull()
        expect(part('card-update-names')!.querySelector('img, b')).toBeNull()
        expect(document.body.dataset.pwned).toBeUndefined()
    })

    test('(RR M34) the version line shows markup in a version literally', () => {
        show(summaryOf({}, { versionOld: '<i>1</i>', versionNew: '<img src=x onerror=1>' }))
        expect(part('card-update-version')!.textContent).toBe('Version: <i>1</i> to <img src=x onerror=1>')
        expect(part('card-update-version')!.querySelector('i, img')).toBeNull()
    })
})

describe('pictures', () => {
    test('(CG) a picture that loads is shown with its label, one that does not load is left out, and the sheet still works', async () => {
        h.images.set('old-loc', 'data:image/png;base64,AAAA')
        show(summaryOf({ name: { changed: true, entryCount: 1 } }), { oldImage: 'old-loc', newImage: 'missing-loc' })
        await settle()
        expect((part('card-update-image-old') as HTMLImageElement).src).toBe('data:image/png;base64,AAAA')
        expect(part('card-update-image-new')).toBeNull()
        expect(apply().disabled).toBe(false)
    })

    test('(CG) a lookup that throws leaves the picture out and does not break the sheet', async () => {
        h.getCharImage.mockImplementation(async () => { throw new Error('no portrait') })
        show(summaryOf({ name: { changed: true, entryCount: 1 } }), { oldImage: 'x' })
        await settle()
        expect(part('card-update-image-old')).toBeNull()
        expect(apply().disabled).toBe(false)
    })

    test('(CG) no location asks for no picture', async () => {
        show(summaryOf(), { oldImage: '', newImage: '' })
        await settle()
        expect(h.getCharImage).not.toHaveBeenCalled()
        expect(part('card-update-pictures')).toBeNull()
    })
})
