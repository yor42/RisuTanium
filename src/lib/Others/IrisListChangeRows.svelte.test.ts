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
import type { IrisListCardRow, IrisListCardSetting, IrisListOp, IrisListPosition, IrisListProposal, IrisLoreChange, IrisRegexChange } from 'src/ts/iris/irisListKind'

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

/** A lore proposal whose rows carry the given card rows; the change bodies are never read by the card. */
function loreProposal(rows: IrisListCardRow[]): IrisListProposal {
    const changes = rows.map((row): IrisLoreChange => ({
        op: 'delete', target: { index: 0, id: null, json: '{}', twins: 1, key: null }, label: `${row.op}: ${row.name}`, row,
    }))
    return Object.freeze({
        id: 'iris-list-2', key: 'dialogue:A', chaId: 'A', characterName: 'Alice', list: 'globalLore' as const,
        changes: Object.freeze(changes), addedHosts: Object.freeze([]), addedMore: 0,
    })
}

const top = (n: number, total: number): IrisListPosition => ({ n, total, folder: null, top: true, before: null })
const inFolder = (folder: string, n: number, total: number): IrisListPosition => ({ n, total, folder, top: false, before: null })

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

    test('C3 a regex move row shows its positions on one line; unchanged settings are not shown', () => {
        const root = showRows(regexProposal([
            rowOf('move', [], { from: top(3, 5), to: top(1, 5) }),
        ]))
        const rows = Array.from(root.querySelectorAll('[data-part="iris-proposal-row"]'))
        expect(rows[0].textContent).toContain('Position 3 of 5 → Position 1 of 5')
        expect(rows[0].textContent).not.toContain(language.iris.proposalBefore)
        expect(rows[0].textContent).not.toContain('From:')
    })

    test('C-F1 a lore move shows From/To with ordinal, before-name, Top level and an unnamed folder', () => {
        const root = showRows(loreProposal([
            rowOf('move', [], { name: 'Sword', from: inFolder('Weapons', 3, 5), to: { ...top(2, 4), before: { name: 'Armor', folder: true } } }),
            rowOf('move', [], { name: 'Bow', from: inFolder('', 1, 2), to: inFolder('Weapons', 4, 4) }),
            rowOf('move', [], { name: 'Hat', from: top(1, 3), to: { ...inFolder('', 1, 3), before: { name: '', folder: false } } }),
            rowOf('move', [], { name: 'Cape', from: top(11, 20), to: { ...top(3, 3), before: { name: '', folder: true } } }),
        ]))
        const rows = Array.from(root.querySelectorAll('[data-part="iris-proposal-row"]'))
        const lines = (row: Element) => Array.from(row.querySelectorAll('[data-part="iris-proposal-text"]')).map((node) => node.textContent?.trim()).slice(1)
        expect(lines(rows[0])).toEqual(['From: Weapons, 3rd', 'To: Top level, before "Armor"'])
        expect(lines(rows[1])).toEqual([`From: ${language.sidebarUi.unnamedFolder}, 1st`, 'To: Weapons, last'])
        expect(lines(rows[2])).toEqual(['From: Top level, 1st', `To: ${language.sidebarUi.unnamedFolder}, before "${language.sidebarUi.unnamedLore}"`])
        expect(lines(rows[3])).toEqual(['From: Top level, 11th', `To: Top level, before "${language.sidebarUi.unnamedFolder}"`])
        expect(root.textContent).not.toContain('Position')
    })

    test('C-F1 an added entry and a created folder show only the To line', () => {
        const root = showRows(loreProposal([
            rowOf('add', [], { name: 'Fresh', to: { ...top(4, 4), before: null } }),
            { ...rowOf('add', [], { name: 'Dir', to: inFolder('Weapons', 2, 2) }), folder: true },
        ]))
        const rows = Array.from(root.querySelectorAll('[data-part="iris-proposal-row"]'))
        expect(rows[0].textContent).toContain('To: Top level, last')
        expect(rows[0].textContent).not.toContain('From:')
        expect(rows[1].textContent).toContain('To: Weapons, last')
        expect(rows[1].textContent).not.toContain('From:')
    })

    test('C-F2 folder rows use the folder words, the delete note and data-op=delete, and a delete shows no settings', () => {
        const folder = (op: IrisListOp, settings: IrisListCardSetting[] = []): IrisListCardRow => ({ ...rowOf(op, settings, { name: 'Weapons' }), folder: true })
        const root = showRows(loreProposal([
            folder('add'),
            folder('change', [setting('Name', 'Old', 'Weapons')]),
            folder('move'),
            folder('delete'),
            rowOf('delete', [setting('Content', 'old text', null)], { name: 'Plain' }),
        ]))
        const rows = Array.from(root.querySelectorAll('[data-part="iris-proposal-row"]'))
        const titles = rows.map((row) => row.querySelector('[data-part="iris-proposal-text"]')?.textContent?.trim())
        expect(titles).toEqual([
            `${language.iris.listOpAddFolder}: Weapons`,
            `${language.iris.listOpRenameFolder}: Weapons`,
            `${language.iris.listOpMoveFolder}: Weapons`,
            `${language.iris.listOpDeleteFolder}: Weapons`,
            `${language.iris.listOpDelete}: Plain`,
        ])
        expect(rows[1].textContent).toContain(language.iris.proposalBefore)
        expect(rows[1].textContent).toContain(language.iris.proposalAfter)
        expect(rows[3].getAttribute('data-op')).toBe('delete')
        expect(rows[3].textContent).toContain(language.iris.listDeleteFolderNote)
        expect(rows[3].textContent).not.toContain(language.iris.listDeleteNote)
        expect(rows[3].textContent).not.toContain(language.iris.proposalBefore)
        expect(rows[4].textContent).toContain(language.iris.listDeleteNote)
        expect(rows[4].textContent).not.toContain(language.iris.listDeleteFolderNote)
    })

    test('C-F3 a reordering character in a folder name or a before-name is shown as its code', () => {
        const root = showRows(loreProposal([
            rowOf('move', [], { from: inFolder('F<i>\u202e', 1, 2), to: { ...top(1, 2), before: { name: 'B<b>\u202e', folder: false } } }),
        ]))
        expect(root.querySelector('i')).toBeNull()
        expect(root.querySelector('b')).toBeNull()
        expect(root.textContent).toContain('From: F<i>\\u202e, 1st')
        expect(root.textContent).toContain('before "B<b>\\u202e"')
        expect(root.textContent).not.toContain('\u202e')
    })

    test('C-F3 mutant: with an identity escape the folder and the before-name keep the raw reordering character', () => {
        escaping.identity = true
        const root = showRows(loreProposal([
            rowOf('move', [], { from: inFolder('F\u202e', 1, 2), to: { ...top(1, 2), before: { name: 'B\u202e', folder: false } } }),
        ]))
        expect(root.textContent).toContain('F\u202e, 1st')
        expect(root.textContent).toContain('B\u202e')
    })

    test('the list card reuses the card shell, the link line and the buttons, and a plain persona shows no Iris', () => {
        const proposal = regexProposal([rowOf('add', [setting('Find', null, 'x')])], { hosts: ['example.com'] })
        const root = showCard(proposal, 'plain')
        expect(root.querySelector('[data-part="iris-proposal-row"][data-op="add"]')).not.toBeNull()
        const folders = showCard(loreProposal([
            { ...rowOf('add', [], { name: 'Dir', to: top(1, 1) }), folder: true },
            { ...rowOf('delete', [], { name: 'Dir' }), folder: true },
        ]), 'plain')
        expect(folders.querySelectorAll('[data-part="iris-proposal-row"]')).toHaveLength(2)
        expect(folders.textContent).not.toContain('Iris')
        expect(root.querySelector('[data-part="iris-proposal-links"]')?.textContent).toContain('example.com')
        expect(root.querySelector('[data-part="iris-proposal-apply"]')).not.toBeNull()
        expect(root.textContent).not.toContain('Iris')
        expect(showCard(proposal, 'iris').textContent).toContain('Iris')
    })

    test('C4 a reordering character in the Before side is shown as its code', () => {
        const root = showRows(regexProposal([
            rowOf('change', [setting('Find', 'x<b>old</b>\u202ey', 'new', true)]),
        ]))
        expect(root.querySelector('b')).toBeNull()
        expect(root.textContent).toContain('x<b>old</b>\\u202ey')
        expect(root.textContent).not.toContain('\u202e')
    })

    test('C4 mutant: with an identity escape the Before side keeps the raw reordering character', () => {
        escaping.identity = true
        const root = showRows(regexProposal([
            rowOf('change', [setting('Find', 'old\u202ey', 'new', true)]),
        ]))
        expect(root.textContent).toContain('old\u202ey')
    })

    test('L1 English ordinals: 1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 101st 111th', () => {
        const ordinal = language.iris.listOrdinal
        expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal))
            .toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th'])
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
