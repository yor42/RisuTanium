// @vitest-environment jsdom

/**
 * The custom slash command editor page (T5.11 UI, T5.16, T5.29 UI): validate on blur with per-field messages and
 * counters, Save disabled while invalid, badges, alphabetical rows, unreadable rows that offer only Rename and Delete,
 * a stored value that is not an array kept read-only, and a Delete that asks first.
 *
 * MOCKED: `stores.svelte` (a plain reactive `DBState`) and the confirm dialog. The page and the E1 writers are real,
 * so every write goes through the same identity lookup the app uses. Layout is not measured: jsdom has none, so the
 * 360 px row checks the classes the page's single column and tap targets depend on.
 *
 * Labels: (D) diagnostic over a new component, backed by the S5 plan mutants M5.35 and M5.41 for the write rows.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'

vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('../../../ts/stores.svelte')
})
vi.mock(import('../../../ts/alert'), () => ({ alertConfirm: vi.fn() }) as unknown as typeof import('../../../ts/alert'))

import { language } from '../../../lang'
import { alertConfirm } from '../../../ts/alert'
import { DBState } from '../../../ts/stores.svelte'
import SlashCommandsSettings from './SlashCommandsSettings.svelte'

const mounted: Array<ReturnType<typeof mount>> = []

function seed(value: unknown, extra: Record<string, unknown> = {}): void {
    DBState.db = { ...extra, ...(value === undefined ? {} : { slashCommands: value }) } as unknown as Database
}

function stored(): unknown {
    return Reflect.get(DBState.db, 'slashCommands')
}

function rec(name: string, expansion = 'hello', extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, id: `id-${name}`, name, expansion, ...extra }
}

function render(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(SlashCommandsSettings, { target }))
    flushSync()
    return target
}

function one<T extends HTMLElement>(root: ParentNode, id: string): T {
    const found = root.querySelector<T>(`[data-testid="${id}"]`)
    if (!found) throw new Error(`missing ${id}`)
    return found
}

function all(root: ParentNode, id: string): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)]
}

function maybe(root: ParentNode, id: string): HTMLElement | null {
    return root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function type(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function blur(field: HTMLElement): void {
    field.dispatchEvent(new FocusEvent('blur'))
    flushSync()
}

function click(button: HTMLElement): void {
    button.click()
    flushSync()
}

async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

function rowFor(root: HTMLElement, name: string): HTMLElement {
    const row = all(root, 'slash-custom-row').find((candidate) => candidate.dataset.name === name)
    if (!row) throw new Error(`no row ${name}`)
    return row
}

function fill(root: HTMLElement, name: string, expansion = 'hello', description = ''): void {
    type(one<HTMLInputElement>(root, 'slash-custom-name'), name)
    type(one<HTMLTextAreaElement>(root, 'slash-custom-expansion'), expansion)
    type(one<HTMLInputElement>(root, 'slash-custom-description'), description)
}

beforeEach(() => {
    vi.mocked(alertConfirm).mockReset()
    seed(undefined)
})

afterEach(() => {
    for (const handle of mounted.splice(0)) unmount(handle)
    document.body.innerHTML = ''
})

describe('page title (#1611)', () => {
    test('the page opens with an h2 carrying the name of its menu entry', () => {
        const root = render()
        const heading = root.querySelector('h2')
        expect(heading?.textContent).toBe(language.settingsShellViewSlashCommands)
        expect(root.querySelector('[data-testid="slash-custom-page"]')?.firstElementChild).toBe(heading)
    })
})

describe('adding a command', () => {
    test('a valid command is written through the add writer and the form closes', () => {
        const root = render()
        click(one(root, 'slash-custom-add'))
        fill(root, 'greet', '/send hi', 'Says hi')
        const save = one<HTMLButtonElement>(root, 'slash-custom-save')
        expect(save.disabled).toBe(false)
        click(save)
        const list = stored() as Record<string, unknown>[]
        expect(list).toHaveLength(1)
        expect(list[0]).toMatchObject({ v: 1, name: 'greet', expansion: '/send hi', description: 'Says hi' })
        expect(typeof list[0].id).toBe('string')
        expect(maybe(root, 'slash-custom-form')).toBeNull()
        expect(rowFor(root, 'greet')).toBeTruthy()
    })

    test('reproducer: Save adds the command on a page without crypto.randomUUID (plain-HTTP self-hosting)', () => {
        const descriptor = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID')
        Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true, writable: true })
        try {
            const root = render()
            click(one(root, 'slash-custom-add'))
            fill(root, 'greet', '/send hi')
            click(one(root, 'slash-custom-save'))
            const list = stored() as Record<string, unknown>[]
            expect(list).toHaveLength(1)
            expect(typeof list[0].id).toBe('string')
            expect(maybe(root, 'slash-custom-form')).toBeNull()
        } finally {
            if (descriptor) Object.defineProperty(globalThis.crypto, 'randomUUID', descriptor)
            else delete (globalThis.crypto as { randomUUID?: unknown }).randomUUID
        }
    })

    test('Save is disabled while any field is invalid, and no message shows before the field is left', () => {
        const root = render()
        click(one(root, 'slash-custom-add'))
        const save = one<HTMLButtonElement>(root, 'slash-custom-save')
        expect(save.disabled).toBe(true)
        expect(one(root, 'slash-custom-error-name').textContent).toBe('')
        type(one<HTMLInputElement>(root, 'slash-custom-name'), 'Bad Name')
        expect(one(root, 'slash-custom-error-name').textContent).toBe('')
        expect(save.disabled).toBe(true)
        click(save)
        expect(stored()).toBeUndefined()
    })

    test('blur shows the message of each field', () => {
        const root = render()
        click(one(root, 'slash-custom-add'))
        const name = one<HTMLInputElement>(root, 'slash-custom-name')
        type(name, 'Bad Name')
        blur(name)
        expect(one(root, 'slash-custom-error-name').textContent).toBe(language.slashCustomErrNameFormat)
        const expansion = one<HTMLTextAreaElement>(root, 'slash-custom-expansion')
        blur(expansion)
        expect(one(root, 'slash-custom-error-expansion').textContent).toBe(language.slashCustomErrExpansionEmpty)
        const description = one<HTMLInputElement>(root, 'slash-custom-description')
        type(description, 'x'.repeat(121))
        blur(description)
        expect(one(root, 'slash-custom-error-description').textContent).toBe(language.slashCustomErrDescriptionLong)
        type(expansion, 'y'.repeat(2001))
        expect(one(root, 'slash-custom-error-expansion').textContent).toBe(language.slashCustomErrExpansionLong)
    })

    test.each([
        ['a built-in name', 'send', () => language.slashCustomErrNameBuiltin('send')],
        ['a name that is taken', 'taken', () => language.slashCustomErrNameTaken('taken')],
    ])('%s is refused with its own message', (_label, typed, expected) => {
        seed([rec('taken')])
        const root = render()
        click(one(root, 'slash-custom-add'))
        const name = one<HTMLInputElement>(root, 'slash-custom-name')
        type(name, typed)
        blur(name)
        expect(one(root, 'slash-custom-error-name').textContent).toBe(expected())
    })

    test('a slot in a command name and an empty command between pipes get their messages', () => {
        const root = render()
        click(one(root, 'slash-custom-add'))
        const expansion = one<HTMLTextAreaElement>(root, 'slash-custom-expansion')
        type(expansion, '/{{arg}} x')
        blur(expansion)
        expect(one(root, 'slash-custom-error-expansion').textContent).toBe(language.slashCustomErrSlotInName)
        type(expansion, '/send a | | /send b')
        expect(one(root, 'slash-custom-error-expansion').textContent).toBe(language.slashCustomErrEmptySegment)
    })

    test('counters follow each field against its limit', () => {
        const root = render()
        click(one(root, 'slash-custom-add'))
        fill(root, 'abc', 'hello world', 'hey')
        expect(one(root, 'slash-custom-counter-name').textContent).toBe('3/32')
        expect(one(root, 'slash-custom-counter-expansion').textContent).toBe('11/2000')
        expect(one(root, 'slash-custom-counter-description').textContent).toBe('3/120')
    })

    test('Cancel closes the form and writes nothing', () => {
        const root = render()
        click(one(root, 'slash-custom-add'))
        fill(root, 'abc')
        click(one(root, 'slash-custom-cancel'))
        expect(maybe(root, 'slash-custom-form')).toBeNull()
        expect(stored()).toBeUndefined()
    })

    test('at 100 commands Add is disabled and the limit is named', () => {
        seed(Array.from({ length: 100 }, (_value, at) => rec(`c${at}`)))
        const root = render()
        expect(one<HTMLButtonElement>(root, 'slash-custom-add').disabled).toBe(true)
        expect(one(root, 'slash-custom-limit').textContent).toBe(language.slashCustomLimitReached)
    })
})

describe('rows', () => {
    test('rows are alphabetical ignoring case, with entries that have no string name after them in stored order', () => {
        seed([rec('zed'), 42, rec('Alpha'), { v: 9 }, rec('mid')])
        const root = render()
        const labels = all(root, 'slash-custom-label').map((label) => label.textContent)
        expect(labels).toEqual(['/Alpha', '/mid', '/zed', '#2', '#4'])
    })

    test('each row shows its kind, its description and the badge of its state', () => {
        seed([
            rec('texty', 'hello', { description: 'A text one' }),
            rec('cmdy', '/send hi'),
            rec('send'),
            rec('dup'),
            rec('dup', '/send x'),
            rec('quiet', 'x', { surfaces: ['utility'] }),
            rec('bad name'),
            { v: 9, name: 'future', expansion: 'x' },
        ])
        const root = render()
        const badge = (name: string): string | undefined => maybe(rowFor(root, name), 'slash-custom-badge')?.dataset.badge
        expect(badge('texty')).toBeUndefined()
        expect(badge('send')).toBe('shadowed')
        expect(all(rowFor(root, 'dup'), 'slash-custom-badge')).toHaveLength(0)
        expect(all(root, 'slash-custom-badge').filter((node) => node.dataset.badge === 'duplicate')).toHaveLength(1)
        expect(badge('quiet')).toBe('utility')
        expect(badge('bad name')).toBe('invalid')
        expect(badge('future')).toBe('unreadable')
        expect(one(rowFor(root, 'texty'), 'slash-custom-kind').textContent).toBe(language.slashCustomKindText)
        expect(one(rowFor(root, 'cmdy'), 'slash-custom-kind').textContent).toBe(language.slashCustomKindCommand)
        expect(one(rowFor(root, 'texty'), 'slash-custom-description-text').textContent).toBe('A text one')
        expect(one(rowFor(root, 'future'), 'slash-custom-badge').textContent).toBe(language.slashCustomBadgeUnreadable)
    })

    test('a numeric description is not shown', () => {
        seed([rec('num', 'x', { description: 7 })])
        const root = render()
        expect(maybe(rowFor(root, 'num'), 'slash-custom-description-text')).toBeNull()
    })

    test('an unreadable object row offers Rename and Delete only; a non-object row offers Delete only', () => {
        seed([{ v: 9, name: 'future', expansion: 'x' }, 'text'])
        const root = render()
        const future = rowFor(root, 'future')
        expect(maybe(future, 'slash-custom-edit')).toBeNull()
        expect(maybe(future, 'slash-custom-rename')).toBeTruthy()
        expect(maybe(future, 'slash-custom-delete')).toBeTruthy()
        const plain = all(root, 'slash-custom-row').find((row) => row.dataset.name === '')!
        expect(maybe(plain, 'slash-custom-edit')).toBeNull()
        expect(maybe(plain, 'slash-custom-rename')).toBeNull()
        expect(maybe(plain, 'slash-custom-delete')).toBeTruthy()
    })

    test('a readable row offers Edit and Delete, not Rename', () => {
        seed([rec('ok')])
        const root = render()
        const row = rowFor(root, 'ok')
        expect(maybe(row, 'slash-custom-edit')).toBeTruthy()
        expect(maybe(row, 'slash-custom-rename')).toBeNull()
    })
})

describe('editing', () => {
    test('Save keeps the keys the editor does not own and a numeric description when the field is left empty', () => {
        seed([rec('keep', 'old', { description: 7, surfaces: ['utility'], future: { a: 1 } })])
        const root = render()
        click(one(rowFor(root, 'keep'), 'slash-custom-edit'))
        expect(one<HTMLInputElement>(root, 'slash-custom-description').value).toBe('')
        type(one<HTMLTextAreaElement>(root, 'slash-custom-expansion'), 'new text')
        click(one(root, 'slash-custom-save'))
        expect((stored() as unknown[])[0]).toMatchObject({ v: 1, id: 'id-keep', name: 'keep', expansion: 'new text', description: 7, surfaces: ['utility'], future: { a: 1 } })
    })

    test('the form starts from the stored values and its own name is not a duplicate', () => {
        seed([rec('keep', '/send a', { description: 'D' })])
        const root = render()
        click(one(rowFor(root, 'keep'), 'slash-custom-edit'))
        expect(one<HTMLInputElement>(root, 'slash-custom-name').value).toBe('keep')
        expect(one<HTMLTextAreaElement>(root, 'slash-custom-expansion').value).toBe('/send a')
        expect(one<HTMLInputElement>(root, 'slash-custom-description').value).toBe('D')
        expect(one<HTMLButtonElement>(root, 'slash-custom-save').disabled).toBe(false)
    })

    test('Save after the record was replaced answers changed and writes nothing', () => {
        seed([rec('keep', 'old')])
        const root = render()
        click(one(rowFor(root, 'keep'), 'slash-custom-edit'))
        const before = stored() as unknown[]
        const replaced = rec('renamed', 'swapped elsewhere')
        before[0] = replaced
        flushSync()
        type(one<HTMLTextAreaElement>(root, 'slash-custom-expansion'), 'mine')
        click(one(root, 'slash-custom-save'))
        expect(one(root, 'slash-custom-notice').textContent).toBe(language.slashCustomChanged)
        expect((stored() as Record<string, unknown>[])[0].expansion).toBe('swapped elsewhere')
        expect(maybe(root, 'slash-custom-form')).toBeNull()
    })

    test('Save after a reorder writes the record that was opened, not the one now at its index', () => {
        seed([rec('first', 'one'), rec('second', 'two')])
        const root = render()
        click(one(rowFor(root, 'first'), 'slash-custom-edit'))
        const list = stored() as unknown[]
        const swap = list[0]
        list[0] = list[1]
        list[1] = swap
        flushSync()
        type(one<HTMLTextAreaElement>(root, 'slash-custom-expansion'), 'edited')
        click(one(root, 'slash-custom-save'))
        const after = stored() as Record<string, unknown>[]
        expect(after.map((item) => [item.name, item.expansion])).toEqual([['second', 'two'], ['first', 'edited']])
    })

    test('Rename writes only the name of an unreadable object', () => {
        seed([{ v: 9, name: 'future', expansion: 7, extra: { keep: true } }])
        const root = render()
        click(one(rowFor(root, 'future'), 'slash-custom-rename'))
        expect(maybe(root, 'slash-custom-expansion')).toBeNull()
        const name = one<HTMLInputElement>(root, 'slash-custom-name')
        expect(name.value).toBe('future')
        type(name, 'fresh')
        click(one(root, 'slash-custom-save'))
        expect(stored()).toEqual([{ v: 9, name: 'fresh', expansion: 7, extra: { keep: true } }])
    })

    test('Rename refuses a built-in name', () => {
        seed([{ v: 9, name: 'future', expansion: 'x' }])
        const root = render()
        click(one(rowFor(root, 'future'), 'slash-custom-rename'))
        const name = one<HTMLInputElement>(root, 'slash-custom-name')
        type(name, 'send')
        blur(name)
        expect(one(root, 'slash-custom-error-name').textContent).toBe(language.slashCustomErrNameBuiltin('send'))
        expect(one<HTMLButtonElement>(root, 'slash-custom-save').disabled).toBe(true)
    })
})

describe('deleting', () => {
    test('Delete asks first and a refusal writes nothing', async () => {
        seed([rec('keep'), rec('other')])
        vi.mocked(alertConfirm).mockResolvedValue(false)
        const root = render()
        const before = stored()
        click(one(rowFor(root, 'keep'), 'slash-custom-delete'))
        await settle()
        expect(alertConfirm).toHaveBeenCalledWith(language.slashCustomDeleteConfirm('keep'))
        expect(stored()).toBe(before)
        expect(all(root, 'slash-custom-row')).toHaveLength(2)
    })

    test('an accepted Delete removes exactly that entry, whatever it is', async () => {
        seed([rec('keep'), 'text', { v: 9 }])
        vi.mocked(alertConfirm).mockResolvedValue(true)
        const root = render()
        const plain = all(root, 'slash-custom-row').find((row) => row.dataset.name === '')!
        click(one(plain, 'slash-custom-delete'))
        await settle()
        expect(alertConfirm).toHaveBeenCalledWith(language.slashCustomDeleteConfirmUnnamed(2))
        expect(stored()).toEqual([rec('keep'), { v: 9 }])
    })

    test('a record replaced while the confirm was open answers changed and is kept', async () => {
        seed([rec('keep')])
        let release: (value: boolean) => void = () => {}
        vi.mocked(alertConfirm).mockReturnValue(new Promise<boolean>((resolve) => { release = resolve }))
        const root = render()
        click(one(rowFor(root, 'keep'), 'slash-custom-delete'))
        ;(stored() as unknown[])[0] = rec('keep', 'replaced')
        release(true)
        await settle()
        expect(one(root, 'slash-custom-notice').textContent).toBe(language.slashCustomChanged)
        expect(stored()).toEqual([rec('keep', 'replaced')])
    })
})

describe('a stored value that is not an array', () => {
    test.each([[{ v: 9, list: [1] }], ['text'], [null], [7]])('%j is kept read-only: no add, no form, no write', (value) => {
        seed(value)
        const root = render()
        expect(one(root, 'slash-custom-readonly').textContent).toBe(language.slashCustomListUnreadable)
        expect(maybe(root, 'slash-custom-add')).toBeNull()
        expect(maybe(root, 'slash-custom-form')).toBeNull()
        expect(all(root, 'slash-custom-row')).toHaveLength(0)
        expect(stored()).toEqual(value)
    })
})

describe('layout at 360 px', () => {
    test('every control is a tap target and the page holds no column layout', () => {
        seed([rec('keep'), { v: 9, name: 'future', expansion: 'x' }])
        const previous = window.innerWidth
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 })
        try {
            const root = render()
            click(one(root, 'slash-custom-add'))
            const controls = [...root.querySelectorAll<HTMLElement>('button, input, textarea')]
            expect(controls.length).toBeGreaterThan(6)
            for (const control of controls) {
                expect(control.className, control.outerHTML).toMatch(/\bmin-h-(11|24)\b/)
            }
            expect(root.innerHTML).not.toMatch(/\b(grid-cols|md:|sm:|lg:)/)
        } finally {
            Object.defineProperty(window, 'innerWidth', { configurable: true, value: previous })
        }
    })
})
