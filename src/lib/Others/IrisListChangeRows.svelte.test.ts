// @vitest-environment jsdom
/**
 * The rows of a list suggestion render each change as escaped text: markup stays text, a reordering or invisible
 * character is shown as its code, the After side of a regex script is never collapsed, and the Before side, a deleted
 * entry and every other long value open collapsed under a size line. The real component is mounted; only the proposal
 * objects are built by hand, in the shape the snapshot freezes.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))

const escaping = vi.hoisted(() => ({ identity: false }))

// An identity escape proves the escaped-text assertions below depend on the real escape (MC-239).
vi.mock('src/ts/process/mcp/risuaccess/writeApproval', async (importActual) => {
    const actual = await importActual<typeof import('src/ts/process/mcp/risuaccess/writeApproval')>()
    return {
        ...actual,
        escapeForApproval: (text: string, options: { singleLine: boolean }) => escaping.identity ? text : actual.escapeForApproval(text, options),
    }
})

import IrisListChangeRows from './IrisListChangeRows.svelte'
import IrisProposalCard from './IrisProposalCard.svelte'
import { language } from 'src/lang'
import type { IrisCard } from 'src/ts/iris/irisSession.svelte'
import type { IrisListCardRow, IrisListCardSetting, IrisListOp, IrisListPosition, IrisListProposal, IrisRegexChange } from 'src/ts/iris/irisListKind'

const COLLAPSE_OVER = 400

function setting(title: string, before: string | null, after: string | null, afterFull = false): IrisListCardSetting {
    return {
        title, before, after, afterFull,
        beforeSize: { chars: before?.length ?? 0, lines: 1 },
        afterSize: { chars: after?.length ?? 0, lines: 1 },
    }
}

function rowOf(op: IrisListOp, settings: IrisListCardSetting[], extra: { name?: string, from?: IrisListPosition | null, to?: IrisListPosition | null } = {}): IrisListCardRow {
    const name = extra.name ?? 'Script'
    return { op, name, header: name, settings, from: extra.from ?? null, to: extra.to ?? null }
}

/** A regex proposal whose rows carry the given card rows; the change bodies are never read by the card. */
function regexProposal(rows: IrisListCardRow[], extra: { hosts?: string[] } = {}): IrisListProposal {
    const changes = rows.map((row): IrisRegexChange => ({
        op: 'delete', target: { index: 0, json: '{}', twins: 1 }, label: `${row.op}: ${row.name}`, row,
    }))
    return Object.freeze({
        id: 'iris-list-1', key: 'dialogue:A', chaId: 'A', characterName: 'Alice', list: 'customscript' as const,
        changes: Object.freeze(changes), addedHosts: Object.freeze(extra.hosts ?? []), addedMore: 0,
    })
}

const mounted: object[] = []

function showRows(proposal: IrisListProposal): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(IrisListChangeRows, { target, props: { proposal } }))
    flushSync()
    return target
}

function showCard(proposal: IrisListProposal, persona: 'iris' | 'plain' = 'iris'): HTMLElement {
    const card = Object.freeze({ proposal, state: 'pending', message: '' }) as IrisCard
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(IrisProposalCard, { target, props: { card, persona, running: false, applyingAny: false, onapply: () => {}, ondiscard: () => {} } }))
    flushSync()
    return target
}

afterEach(async () => {
    escaping.identity = false
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.innerHTML = ''
})

const toggles = (root: HTMLElement) => root.querySelectorAll('[data-part="iris-proposal-toggle"]')

describe('the rows of a list suggestion', () => {
    test('C1 markup in a name and a value renders as text and a reordering or invisible character as its code', () => {
        const hostile = '<img src=x onerror=alert(1)>a‮b​c'
        const root = showRows(regexProposal([rowOf('change', [setting('Find', 'old', hostile, true)], { name: 'Na‮me<b>x</b>' })]))
        expect(root.querySelector('img')).toBeNull()
        expect(root.querySelector('b')).toBeNull()
        expect(root.textContent).toContain('<img src=x onerror=alert(1)>a\\u202eb\\u200bc')
        expect(root.textContent).toContain('Na\\u202eme<b>x</b>')
        expect(root.textContent).not.toContain('‮')
        expect(root.textContent).not.toContain('​')
    })

    test('C1 mutant: with an identity escape the same input leaves the raw reordering character in the card', () => {
        escaping.identity = true
        const root = showRows(regexProposal([rowOf('change', [setting('Find', 'old', 'a‮b', true)], { name: 'Na‮me' })]))
        expect(root.textContent).toContain('‮')
    })

    test('C2 the After side of an added regex script is shown in full with no toggle, and keeps its size line', () => {
        const out = 'z'.repeat(5000)
        const root = showRows(regexProposal([rowOf('add', [setting('Replace', null, out, true)])]))
        expect(root.textContent).toContain(out)
        expect(toggles(root).length).toBe(0)
        expect(root.textContent).toContain('5000')
    })

    test('C2 a regex change shows its After in full, and its Before collapsed with a size line and one toggle', () => {
        const before = 'b'.repeat(5000)
        const after = 'a'.repeat(5000)
        const root = showRows(regexProposal([rowOf('change', [setting('Replace', before, after, true)])]))
        expect(root.textContent).toContain(after)
        expect(root.textContent).not.toContain('b'.repeat(COLLAPSE_OVER + 1))
        expect(root.textContent).toContain('5000')
        expect(toggles(root).length).toBe(1)
        ;(toggles(root)[0] as HTMLButtonElement).click()
        flushSync()
        expect(root.textContent).toContain(before)
    })

    test('C2 a deleted script collapses its text under a size line, and a long lore content collapses on add and change', () => {
        const long = 'q'.repeat(5000)
        const deleted = showRows(regexProposal([rowOf('delete', [setting('Replace', long, null)])]))
        expect(deleted.textContent).not.toContain('q'.repeat(COLLAPSE_OVER + 1))
        expect(deleted.textContent).toContain('5000')
        expect(toggles(deleted).length).toBe(1)

        const lore = showRows(regexProposal([
            rowOf('add', [setting('Content', null, long)]),
            rowOf('change', [setting('Content', 'old', long)]),
        ]))
        expect(lore.textContent).not.toContain('q'.repeat(COLLAPSE_OVER + 1))
        expect(toggles(lore).length).toBe(2)
    })

    test('C3 a delete row carries data-op=delete, the undo note and only the old entry; add and change rows carry their own op', () => {
        const root = showRows(regexProposal([
            rowOf('delete', [setting('Find', 'old text', null)], { name: 'Gone' }),
            rowOf('add', [setting('Find', null, 'new text')], { name: 'Fresh' }),
        ]))
        const rows = Array.from(root.querySelectorAll('[data-part="iris-proposal-row"]'))
        expect(rows.map((row) => row.getAttribute('data-op'))).toEqual(['delete', 'add'])
        expect(rows[0].textContent).toContain(language.iris.listDeleteNote)
        expect(rows[0].textContent).toContain('old text')
        expect(rows[0].textContent).not.toContain(language.iris.proposalAfter)
        expect(rows[1].textContent).not.toContain(language.iris.listDeleteNote)
        expect(rows[1].textContent).toContain('new text')
        expect(rows[1].textContent).not.toContain(language.iris.proposalBefore)
    })

    test('C3 a move row shows its positions, and the folder one when the entry stays in a folder; unchanged settings are not shown', () => {
        const root = showRows(regexProposal([
            rowOf('move', [], { from: { n: 3, total: 5, folder: null }, to: { n: 1, total: 5, folder: null } }),
            rowOf('move', [], { from: { n: 2, total: 4, folder: 'F<i>' }, to: { n: 1, total: 4, folder: 'F<i>' } }),
        ]))
        const rows = Array.from(root.querySelectorAll('[data-part="iris-proposal-row"]'))
        expect(rows[0].textContent).toContain('Position 3 of 5 → Position 1 of 5')
        expect(rows[1].textContent).toContain('Position 2 of 4 in F<i> → Position 1 of 4 in F<i>')
        expect(rows[1].querySelector('i')).toBeNull()
        expect(rows[0].textContent).not.toContain(language.iris.proposalBefore)
    })

    test('the list card reuses the card shell, the link line and the buttons, and a plain persona shows no Iris', () => {
        const proposal = regexProposal([rowOf('add', [setting('Find', null, 'x')])], { hosts: ['example.com'] })
        const root = showCard(proposal, 'plain')
        expect(root.querySelector('[data-part="iris-proposal-row"][data-op="add"]')).not.toBeNull()
        expect(root.querySelector('[data-part="iris-proposal-links"]')?.textContent).toContain('example.com')
        expect(root.querySelector('[data-part="iris-proposal-apply"]')).not.toBeNull()
        expect(root.textContent).not.toContain('Iris')
        expect(showCard(proposal, 'iris').textContent).toContain('Iris')
    })

    test('C4 a reordering character in the Before side and in the folder of a position line is shown as its code', () => {
        const root = showRows(regexProposal([
            rowOf('change', [setting('Find', 'x<b>old</b>\u202ey', 'new', true)]),
            rowOf('move', [], { from: { n: 2, total: 4, folder: 'F<i>\u202e' }, to: { n: 1, total: 4, folder: 'F<i>\u202e' } }),
        ]))
        expect(root.querySelector('b')).toBeNull()
        expect(root.querySelector('i')).toBeNull()
        expect(root.textContent).toContain('x<b>old</b>\\u202ey')
        expect(root.textContent).toContain('Position 2 of 4 in F<i>\\u202e → Position 1 of 4 in F<i>\\u202e')
        expect(root.textContent).not.toContain('\u202e')
    })

    test('C4 mutant: with an identity escape the Before side and the folder keep the raw reordering character', () => {
        escaping.identity = true
        const root = showRows(regexProposal([
            rowOf('change', [setting('Find', 'old\u202ey', 'new', true)]),
            rowOf('move', [], { from: { n: 2, total: 4, folder: 'F\u202e' }, to: { n: 1, total: 4, folder: 'F\u202e' } }),
        ]))
        const rows = Array.from(root.querySelectorAll('[data-part="iris-proposal-row"]'))
        expect(rows[0].textContent).toContain('old\u202ey')
        expect(rows[1].textContent).toContain('in F\u202e')
    })

    test('C5 the collapse starts above 400 characters: 400 and fewer show in full, 401 open collapsed under one toggle', () => {
        const few = showRows(regexProposal([rowOf('add', [setting('Content', null, 'q'.repeat(100))])]))
        expect(few.textContent).toContain('q'.repeat(100))
        expect(toggles(few).length).toBe(0)
        const exact = showRows(regexProposal([rowOf('add', [setting('Content', null, 'q'.repeat(COLLAPSE_OVER))])]))
        expect(exact.textContent).toContain('q'.repeat(COLLAPSE_OVER))
        expect(toggles(exact).length).toBe(0)
        const over = showRows(regexProposal([rowOf('add', [setting('Content', null, 'q'.repeat(COLLAPSE_OVER + 1))])]))
        expect(over.textContent).not.toContain('q'.repeat(COLLAPSE_OVER + 1))
        expect(toggles(over).length).toBe(1)
    })

    test('C6 an empty value on either side shows the empty text, not nothing', () => {
        const root = showRows(regexProposal([rowOf('change', [setting('Replace', '', '', true)])]))
        const parts = Array.from(root.querySelectorAll('[data-part="iris-proposal-text"]')).map((node) => node.textContent?.trim())
        expect(parts.filter((text) => text === language.iris.proposalEmpty)).toHaveLength(2)
    })

    test('no part or class name of a list row starts with a reserved overlay prefix', () => {
        const root = showRows(regexProposal([rowOf('change', [setting('Find', 'a'.repeat(900), 'b', true)])]))
        for (const node of Array.from(root.querySelectorAll('*'))) {
            for (const name of [node.getAttribute('data-part') ?? '', ...Array.from(node.classList)]) {
                expect(name).not.toMatch(/^(modal-|memory-progress|save-status-)/)
            }
        }
    })
})
