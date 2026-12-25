// @vitest-environment jsdom

/**
 * The Hooks section of the workspace manager (#1270 H3). (NM) = new-mechanism test: it fails where the section does not
 * exist. (G) = compatibility guard.
 *
 * REAL: the manager, the section, `hooksUiState`, the hook reader, every hook mutator and the policy view. MOCKED:
 * `DBState` (a `$state` object), the dialogs (`alertConfirm` is a spy whose answer each test sets), the file chooser,
 * `downloadFile` and the tool grant store.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0') }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(async () => true), requestSaveNow: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(async () => null), selectSingleFileObject: vi.fn(async () => null) }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn() }))

import { language } from 'src/lang'
import { alertConfirm } from 'src/ts/alert'
import { HOOK_PRESETS } from 'src/ts/process/utility/workspace/hookPresets'
import { commitWorkspaceChange } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceManager from '../WorkspaceManager.svelte'

const t = language.utility.hooks
const RLO = String.fromCharCode(0x202E)

type Obj = Record<string, unknown>

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function byId(root: ParentNode, testId: string): HTMLElement {
    const found = root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

const maybe = (root: ParentNode, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const all = (root: ParentNode, testId: string) => [...root.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)]

async function settle(): Promise<void> {
    for (let i = 0; i < 6; i++) {
        await Promise.resolve()
        flushSync()
    }
}

function install(config: unknown, name = 'Notes'): void {
    const workspace = { id: 'w1', name, createdAt: 1, files: [], ...(config === undefined ? {} : { config }) } as unknown as UtilityWorkspace
    DBState.db = { utilityWorkspaces: [workspace] } as unknown as Database
}

/** Opens the manager on the one workspace and returns the Hooks section. */
function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(WorkspaceManager, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    byId(target, 'workspace-row').click()
    flushSync()
    return target
}

const hooksOf = (root: HTMLElement) => byId(root, 'workspace-hooks')

function config(): Obj {
    return $state.snapshot(DBState.db.utilityWorkspaces![0].config) as unknown as Obj
}

function rules(): Obj[] {
    return ((config().hooks as Obj).rules as Obj[])
}

function buttons(scope: ParentNode): HTMLButtonElement[] {
    return [...scope.querySelectorAll('button')]
}

function buttonText(button: HTMLElement): string {
    return (button.textContent ?? '').trim()
}

/** A button of the scope whose visible text starts with `text` (a rule row's buttons add the rule name in a screen-reader span). */
function button(scope: ParentNode, text: string): HTMLButtonElement {
    const found = buttons(scope).find((candidate) => buttonText(candidate).startsWith(text))
    if (!found) {
        throw new Error(`no button ${text}; have ${buttons(scope).map(buttonText).join(' | ')}`)
    }
    return found
}

const hasButton = (scope: ParentNode, text: string) => buttons(scope).some((candidate) => buttonText(candidate).startsWith(text))

function click(element: HTMLElement): void {
    element.click()
    flushSync()
}

async function clickAsync(element: HTMLElement): Promise<void> {
    element.click()
    await settle()
}

function type(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function choose(select: HTMLSelectElement, value: string): void {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

/** The control a label text names: a text field or textarea inside its label, or the select its span names. */
function field(scope: ParentNode, label: string): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
    const span = [...scope.querySelectorAll('span')].find((candidate) => candidate.textContent === label)
    if (!span) {
        throw new Error(`no label ${label}`)
    }
    const wrapper = span.closest('label')
    if (wrapper) {
        return wrapper.querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([type=checkbox]), textarea')!
    }
    return scope.querySelector<HTMLSelectElement>(`select[aria-labelledby~="${span.id}"]`)!
}

const hasField = (scope: ParentNode, label: string) => [...scope.querySelectorAll('span')].some((candidate) => candidate.textContent === label)

function checkbox(scope: ParentNode, name: string): HTMLInputElement {
    return scope.querySelector<HTMLInputElement>(`input[type=checkbox][aria-label="${name}"]`)!
}

function form(root: HTMLElement): HTMLElement {
    return byId(root, 'workspace-hook-form')
}

function ruleId(index: number): string {
    return `r${String(index).padStart(7, '0')}`
}

const DENY = { id: 'abcd1234', label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, at: 1 }
const NOTE = { id: 'ctx00001', label: 'Note', on: 'run-start', do: 'context', text: 'Be careful.', at: 1 }
const NEWER_DENY = { id: 'new00001', label: 'Future', on: 'future-event', do: 'deny', at: 1 }
const CORRUPT_DENY = { id: 'BAD', label: 'Broken', on: 'before-tool-call', do: 'deny', at: 1 }
const SKIPPED_CONTEXT = { id: 'skp00001', label: 'Later note', on: 'future-event', do: 'context', text: 'x', at: 1 }
const CORRUPT_CONTEXT = { id: 'cor00001', label: 'Bad note', on: 'run-start', do: 'context', text: 5, at: 1 }

function withRules(...list: unknown[]): Obj {
    return { v: 1, hooks: { v: 1, rules: list } }
}

const entries = (root: HTMLElement, list: 'tools' | 'paths'): string[] =>
    all(root, `workspace-deny-${list}`).flatMap((section) => all(section, 'workspace-deny-entry').map((node) => node.textContent ?? ''))

beforeEach(() => {
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    vi.mocked(alertConfirm).mockReset().mockResolvedValue(true)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('the section and its rule list', () => {
    test('(NM) the section sits in the manager and says that hooks never hide files', () => {
        install(undefined)
        const hooks = hooksOf(open())
        expect(hooks.querySelector('h3')?.textContent).toBe(t.heading)
        expect(hooks.textContent).toContain(t.intro)
        expect(t.intro).toContain('Hooks never hide files')
        expect(hooks.textContent).toContain(t.none)
    })

    test('(NM) a readable rule is listed with its name, event and action', () => {
        install(withRules(DENY, NOTE))
        const rows = all(hooksOf(open()), 'workspace-hook-rule')
        expect(rows).toHaveLength(2)
        expect(rows[0].textContent).toContain('No writes')
        expect(rows[0].textContent).toContain(t.event['before-tool-call'])
        expect(rows[0].textContent).toContain(t.ruleAction.deny)
        expect(rows[1].textContent).toContain('Be careful.')
        expect(rows[1].textContent).toContain(t.ruleAction.context)
    })

    test('(NM) a rule with bidi controls and markup in its name renders as text only', () => {
        install(withRules({ ...DENY, label: `<img src=x onerror="window.pwned=1">${RLO}evil` }))
        const hooks = hooksOf(open())
        expect(hooks.querySelector('img')).toBeNull()
        expect(hooks.textContent).not.toContain(RLO)
        expect(all(hooks, 'workspace-hook-rule')[0].textContent).toContain('<img src=x onerror="window.pwned=1">evil')
    })

    test('(NM) a workspace name with bidi controls is escaped in the settings banner', () => {
        install({ v: 1, denyTools: 'x', hooks: { v: 1, rules: [DENY] } }, `A${RLO}B`)
        const banner = byId(hooksOf(open()), 'workspace-hooks-config-unreadable')
        expect(banner.textContent).not.toContain(RLO)
        expect(banner.textContent).toBe(t.configUnreadable('A\\u202eB'))
    })
})

describe('adding a rule', () => {
    test('(NM) a before-send block with literal texts and a detector is stored as entered, and the literal note sits beside the field', () => {
        install(undefined)
        const root = open()
        const hooks = hooksOf(root)
        click(button(hooks, t.add))
        const f = form(root)
        expect(f.textContent).toContain(t.literalNote)
        type(field(f, t.nameLabel) as HTMLInputElement, 'Secret-TOKEN guard')
        type(field(f, t.denyNoteLabel) as HTMLTextAreaElement, 'Not allowed')
        type(field(f, t.textContainsLabel) as HTMLTextAreaElement, 'Secret-TOKEN\n  other \n\n')
        click(checkbox(f, t.detector['api-key']))
        click(button(f, t.save))

        expect(rules()).toHaveLength(1)
        expect(rules()[0]).toMatchObject({
            id: expect.stringMatching(/^[a-z0-9]{8}$/),
            label: 'Secret-TOKEN guard',
            on: 'before-send',
            do: 'deny',
            text: 'Not allowed',
            when: { textContains: ['Secret-TOKEN', 'other'], detectors: ['api-key'] },
        })
        expect(maybe(root, 'workspace-hook-form')).toBeNull()
        expect(all(hooks, 'workspace-hook-rule')[0].textContent).toContain('Secret-TOKEN guard')
    })

    test('(NM) the fields follow the event: a tool event takes tool names and classes and a single action', () => {
        install(undefined)
        const root = open()
        click(button(hooksOf(root), t.add))
        const f = form(root)
        choose(field(f, t.whenLabel) as HTMLSelectElement, 'before-tool-call')
        expect([...(field(f, t.actionLabel) as HTMLSelectElement).options].map((option) => option.value)).toEqual(['deny'])
        expect(hasField(f, t.textContainsLabel)).toBe(false)
        type(field(f, t.nameLabel) as HTMLInputElement, 'No edits')
        type(field(f, t.toolsLabel) as HTMLTextAreaElement, 'write_file\nedit_file')
        type(field(f, t.classesLabel) as HTMLTextAreaElement, 'workspace-write')
        click(button(f, t.save))

        expect(rules()[0]).toMatchObject({ on: 'before-tool-call', do: 'deny', when: { tools: ['write_file', 'edit_file'], classes: ['workspace-write'] } })
        expect(rules()[0]).not.toHaveProperty('text')
    })

    test('(NM) switching the event drops the fields the new event does not take', () => {
        install(undefined)
        const root = open()
        click(button(hooksOf(root), t.add))
        const f = form(root)
        type(field(f, t.textContainsLabel) as HTMLTextAreaElement, 'secret')
        choose(field(f, t.whenLabel) as HTMLSelectElement, 'after-tool-call')
        expect(hasField(f, t.textContainsLabel)).toBe(false)
        expect([...(field(f, t.actionLabel) as HTMLSelectElement).options].map((option) => option.value)).toEqual(['context'])
        type(field(f, t.nameLabel) as HTMLInputElement, 'Say it failed')
        type(field(f, t.contextTextLabel) as HTMLTextAreaElement, 'It failed.')
        click(checkbox(f, t.outcome.error))
        click(button(f, t.save))

        expect(rules()[0]).toMatchObject({ on: 'after-tool-call', do: 'context', text: 'It failed.', when: { outcomes: ['error'] } })
        expect(rules()[0].when).not.toHaveProperty('textContains')

        click(button(hooksOf(root), t.add))
        const again = form(root)
        type(field(again, t.textContainsLabel) as HTMLTextAreaElement, 'kept?')
        choose(field(again, t.whenLabel) as HTMLSelectElement, 'run-start')
        choose(field(again, t.whenLabel) as HTMLSelectElement, 'before-send')
        expect((field(again, t.textContainsLabel) as HTMLTextAreaElement).value).toBe('')
    })

    test('(NM) a refused write shows its text, writes nothing and keeps the form open', () => {
        install(undefined)
        const root = open()
        click(button(hooksOf(root), t.add))
        const f = form(root)
        choose(field(f, t.whenLabel) as HTMLSelectElement, 'run-start')
        type(field(f, t.nameLabel) as HTMLInputElement, 'Empty note')
        click(button(f, t.save))

        expect(byId(hooksOf(root), 'workspace-hooks-notice').textContent).toBe(t.refusal['bad-entry'])
        expect(maybe(root, 'workspace-hook-form')).not.toBeNull()
        expect(DBState.db.utilityWorkspaces![0].config).toBeUndefined()
    })

    test('(NM) the 32-rule cap hides Add and says why; 31 rules still offer it', () => {
        install(withRules(...Array.from({ length: 31 }, (_, i) => ({ ...NOTE, id: ruleId(i) }))))
        const root = open()
        expect(hasButton(hooksOf(root), t.add)).toBe(true)
        for (const { instance, target } of mounted.splice(0)) {
            void unmount(instance as never)
            target.remove()
        }
        install(withRules(...Array.from({ length: 32 }, (_, i) => ({ ...NOTE, id: ruleId(i) }))))
        const full = hooksOf(open())
        expect(hasButton(full, t.add)).toBe(false)
        expect(full.textContent).toContain(t.ruleLimit)
    })
})

describe('editing, turning off and removing a readable rule', () => {
    test('(NM) Edit pre-fills from the stored rule: a literal keeps its case through an edit that changes only the name', () => {
        install(withRules({
            id: 'abcd1234', label: 'Guard', on: 'before-send', do: 'deny', text: 'No', when: { textContains: ['Secret-TOKEN'], modes: ['hybrid'] }, at: 1,
        }))
        const root = open()
        click(button(all(hooksOf(root), 'workspace-hook-rule')[0], t.edit))
        const f = form(root)
        expect((field(f, t.nameLabel) as HTMLInputElement).value).toBe('Guard')
        expect((field(f, t.textContainsLabel) as HTMLTextAreaElement).value).toBe('Secret-TOKEN')
        expect(checkbox(f, t.mode.hybrid).checked).toBe(true)
        expect(checkbox(f, t.mode.utility).checked).toBe(false)
        type(field(f, t.nameLabel) as HTMLInputElement, 'Guard 2')
        click(button(f, t.save))

        expect(rules()).toHaveLength(1)
        expect(rules()[0]).toMatchObject({ id: 'abcd1234', label: 'Guard 2', when: { textContains: ['Secret-TOKEN'], modes: ['hybrid'] } })
    })

    test('(NM) a save after another rule was removed refuses on the rule Edit opened and writes nothing', () => {
        install(withRules(
            { ...NOTE, id: 'aaaa0001', label: 'One' },
            { ...NOTE, id: 'aaaa0002', label: 'Two' },
            { ...NOTE, id: 'aaaa0003', label: 'Three' },
            { ...NOTE, id: 'aaaa0004', label: 'Four' },
        ))
        const root = open()
        click(button(all(hooksOf(root), 'workspace-hook-rule')[2], t.edit))
        click(button(all(hooksOf(root), 'workspace-hook-rule')[0], t.remove))
        const afterRemove = config()
        expect(rules().map((rule) => rule.id)).toEqual(['aaaa0002', 'aaaa0003', 'aaaa0004'])

        const f = form(root)
        expect((field(f, t.nameLabel) as HTMLInputElement).value).toBe('Three')
        type(field(f, t.nameLabel) as HTMLInputElement, 'Three edited')
        click(button(f, t.save))

        expect([t.refusal.changed, t.refusal['not-found']]).toContain(byId(hooksOf(root), 'workspace-hooks-notice').textContent)
        expect(config()).toEqual(afterRemove)
        expect(rules().map((rule) => rule.label)).toEqual(['Two', 'Three', 'Four'])
        expect(maybe(root, 'workspace-hook-form')).not.toBeNull()
    })

    test('(NM) turning a rule off and on writes the flag and shows the state', () => {
        install(withRules(DENY))
        const root = open()
        click(button(all(hooksOf(root), 'workspace-hook-rule')[0], t.turnOff))
        expect(rules()[0].off).toBe(true)
        expect(all(hooksOf(root), 'workspace-hook-rule')[0].textContent).toContain(t.ruleOff)
        click(button(all(hooksOf(root), 'workspace-hook-rule')[0], t.turnOn))
        expect(rules()[0].off).not.toBe(true)
        expect(all(hooksOf(root), 'workspace-hook-rule')[0].textContent).not.toContain(t.ruleOff)
    })

    test('(NM) removing a readable rule writes at once with no confirm and keeps the others', async () => {
        install(withRules(DENY, NOTE))
        const root = open()
        await clickAsync(button(all(hooksOf(root), 'workspace-hook-rule')[0], t.remove))
        expect(alertConfirm).not.toHaveBeenCalled()
        expect(rules().map((rule) => rule.id)).toEqual(['ctx00001'])
    })
})

describe('rules this build cannot read', () => {
    test('(NM) a newer rule shows its note, offers no Remove and no repair, and the other rules stay editable', async () => {
        install(withRules(DENY, NEWER_DENY))
        const before = config()
        const root = open()
        const hooks = hooksOf(root)
        const row = all(hooks, 'workspace-hook-issue')[0]
        expect(row.textContent).toContain(t.ruleNewer)
        expect(buttons(row)).toHaveLength(0)
        expect(hooks.textContent).toContain(t.lockNewer)
        expect(hooks.textContent).toContain(t.lockEffect)
        expect(maybe(hooks, 'workspace-hooks-remove-unreadable')).toBeNull()
        expect(hasButton(all(hooks, 'workspace-hook-rule')[0], t.edit)).toBe(true)
        expect(hasButton(hooks, t.add)).toBe(true)
        expect(config()).toEqual(before)
    })

    test('(NM) a corrupt rule: Remove asks first, cancel leaves the config deep-equal, confirm removes only that rule', async () => {
        install(withRules(DENY, CORRUPT_DENY))
        const before = config()
        const root = open()
        const row = all(hooksOf(root), 'workspace-hook-issue')[0]
        expect(row.textContent).toContain(t.ruleCorrupt)
        vi.mocked(alertConfirm).mockResolvedValue(false)
        await clickAsync(button(row, t.remove))
        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(alertConfirm).toHaveBeenLastCalledWith(t.removeCorruptConfirm)
        expect(config()).toEqual(before)

        vi.mocked(alertConfirm).mockResolvedValue(true)
        await clickAsync(button(all(hooksOf(root), 'workspace-hook-issue')[0], t.remove))
        expect(alertConfirm).toHaveBeenCalledTimes(2)
        expect(rules()).toEqual([DENY])
        expect(all(hooksOf(root), 'workspace-hook-issue')).toHaveLength(0)
    })

    test('(NM) a corrupt rule that changes while the confirm is open is not removed: the refusal is shown and nothing is written', async () => {
        install(withRules(DENY, CORRUPT_DENY))
        const root = open()
        const other = withRules(DENY, { ...CORRUPT_DENY, id: 'BAD2' })
        vi.mocked(alertConfirm).mockImplementationOnce(async () => {
            DBState.db.utilityWorkspaces![0].config = other as unknown as UtilityWorkspace['config']
            return true
        })
        await clickAsync(button(all(hooksOf(root), 'workspace-hook-issue')[0], t.remove))
        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect([t.refusal.changed, t.refusal['not-found']]).toContain(byId(hooksOf(root), 'workspace-hooks-notice').textContent)
        expect(config()).toEqual(other)
    })

    test('(NM) Remove unreadable rules asks first; cancel writes nothing; confirm removes every corrupt rule, blocking or skipped, and leaves a newer rule', async () => {
        install(withRules(DENY, NEWER_DENY, CORRUPT_DENY, CORRUPT_CONTEXT))
        const before = config()
        const root = open()
        const remove = () => byId(hooksOf(root), 'workspace-hooks-remove-unreadable').closest('button')!
        vi.mocked(alertConfirm).mockResolvedValue(false)
        await clickAsync(remove())
        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(alertConfirm).toHaveBeenLastCalledWith(t.removeUnreadableConfirm(2))
        expect(config()).toEqual(before)

        vi.mocked(alertConfirm).mockResolvedValue(true)
        await clickAsync(remove())
        expect(alertConfirm).toHaveBeenCalledTimes(2)
        expect(rules()).toEqual([DENY, NEWER_DENY])
        expect(maybe(hooksOf(root), 'workspace-hooks-remove-unreadable')).toBeNull()
        expect(all(hooksOf(root), 'workspace-hook-issue')).toHaveLength(1)
    })

    test('(NM) a skipped newer context rule says it is skipped, does not lock the workspace and offers no Remove', () => {
        install(withRules(DENY, SKIPPED_CONTEXT))
        const hooks = hooksOf(open())
        const row = all(hooks, 'workspace-hook-issue')[0]
        expect(row.textContent).toContain(t.ruleNewer)
        expect(row.textContent).toContain(t.ruleSkipped)
        expect(buttons(row)).toHaveLength(0)
        expect(maybe(hooks, 'workspace-hooks-lock')).toBeNull()
        expect(hasButton(hooks, t.add)).toBe(true)
        expect(maybe(hooks, 'workspace-hooks-remove-unreadable')).toBeNull()
    })

    test('(NM) a corrupt block offers only Remove unreadable rules: no form, presets or toggles; confirm deletes the block and keeps the rest of the config', async () => {
        install({ v: 1, denyPaths: ['docs'], hooks: [1] })
        const root = open()
        const hooks = hooksOf(root)
        expect(buttons(hooks).map(buttonText)).toEqual([t.removeUnreadable])
        expect(maybe(hooks, 'workspace-hook-presets')).toBeNull()
        expect(maybe(root, 'workspace-hook-form')).toBeNull()
        expect(hooks.textContent).toContain(t.lockCorrupt)

        vi.mocked(alertConfirm).mockResolvedValue(false)
        await clickAsync(buttons(hooks)[0])
        expect(alertConfirm).toHaveBeenLastCalledWith(t.removeBlockConfirm)
        expect(config()).toEqual({ v: 1, denyPaths: ['docs'], hooks: [1] })

        vi.mocked(alertConfirm).mockResolvedValue(true)
        await clickAsync(buttons(hooksOf(root))[0])
        expect(config()).toEqual({ v: 1, denyPaths: ['docs'] })
        expect(hasButton(hooksOf(root), t.add)).toBe(true)
    })

    test('(NM) a newer block shows the newer note and offers nothing: no Remove, no form, no presets, no toggle', () => {
        install({ v: 1, hooks: { v: 2, rules: [DENY] } })
        const root = open()
        const hooks = hooksOf(root)
        expect(hooks.textContent).toContain(t.lockNewer)
        expect(hooks.textContent).toContain(t.lockEffect)
        expect(hooks.querySelectorAll('button, input, select, textarea')).toHaveLength(0)
        expect(maybe(hooks, 'workspace-hook-presets')).toBeNull()
        expect(DBState.db.utilityWorkspaces![0].config).toEqual({ v: 1, hooks: { v: 2, rules: [DENY] } })
    })

    test('(NM) an unreadable config container shows the banner, lists the rule read-only and offers no control at all', async () => {
        const stored = { v: 1, denyTools: 'x', hooks: { v: 1, rules: [DENY, CORRUPT_DENY] } }
        install(stored)
        const root = open()
        const hooks = hooksOf(root)
        expect(byId(hooks, 'workspace-hooks-config-unreadable').textContent).toBe(t.configUnreadable('Notes'))
        expect(all(hooks, 'workspace-hook-rule')).toHaveLength(1)
        expect(all(hooks, 'workspace-hook-rule')[0].textContent).toContain('No writes')
        expect(hooks.querySelectorAll('button, input, select, textarea')).toHaveLength(0)
        expect(maybe(hooks, 'workspace-hook-presets')).toBeNull()
        expect(maybe(root, 'workspace-hook-form')).toBeNull()
        expect(alertConfirm).not.toHaveBeenCalled()
        expect(config()).toEqual(stored)
    })
})

describe('presets', () => {
    function presetRow(root: HTMLElement, index: number): HTMLElement {
        return all(hooksOf(root), 'workspace-hook-preset')[index]
    }

    test('(NM) six presets are offered, in order, with their names and descriptions', () => {
        install(undefined)
        const rows = all(hooksOf(open()), 'workspace-hook-preset')
        expect(rows).toHaveLength(6)
        HOOK_PRESETS.forEach((def, index) => {
            expect(rows[index].textContent).toContain(t.presets[def.id].name)
            expect(rows[index].textContent).toContain(t.presets[def.id].description)
        })
    })

    test.each(HOOK_PRESETS.map((def, index) => [def.id, index] as const))('(NM) tapping %s adds its rule with the preset source and says so', (id, index) => {
        install(undefined)
        const root = open()
        click(button(presetRow(root, index), t.presetAdd))
        expect(rules().length).toBeGreaterThan(0)
        expect(rules()[0]).toMatchObject({ label: t.presets[id].name, from: { preset: id, version: '1' } })
        expect(byId(hooksOf(root), 'workspace-hooks-notice').textContent).toBe(t.presetAdded(t.presets[id].name))
        expect(presetRow(root, index).textContent).toContain(t.presetApplied)
        expect(all(hooksOf(root), 'workspace-hook-rule')).toHaveLength(rules().length)
    })

    test('(NM) the key-send preset blocks with the note from the locale', () => {
        install(undefined)
        const root = open()
        click(button(presetRow(root, 3), t.presetAdd))
        expect(rules()[0]).toMatchObject({ on: 'before-send', do: 'deny', text: t.presets['no-key-send'].denyNote, when: { detectors: ['api-key', 'private-key'] } })
    })

    test.each([
        ['protect-secrets', 0, 'paths', ['secrets', '.env', '.env.local', '**/*.pem', '**/*.key']],
        ['read-only', 1, 'tools', ['workspace-write', 'workspace-delete', 'instruction-write', 'overwrite-move']],
        ['no-deletes', 2, 'tools', ['workspace-delete', 'overwrite-move']],
    ] as const)('(NM) %s writes its deny entries to the Deny rules rows, and each can be removed without touching the rule', (_id, index, list, expected) => {
        install(undefined)
        const root = open()
        click(button(presetRow(root, index), t.presetAdd))
        expect(entries(root, list)).toEqual([...expected])
        expect(config()[list === 'paths' ? 'denyPaths' : 'denyTools']).toEqual([...expected])

        for (let left = expected.length; left > 0; left--) {
            const row = all(root, `workspace-deny-${list}`)[0].querySelector('[data-testid="workspace-deny-row"]')!
            click(button(row, language.utility.library.deny.remove))
            expect(entries(root, list)).toHaveLength(left - 1)
        }
        expect(config()[list === 'paths' ? 'denyPaths' : 'denyTools']).toEqual([])
        expect(rules()).toHaveLength(1)
        expect(rules()[0].from).toEqual({ preset: _id, version: '1' })
    })

    test('(NM) presets without deny entries leave both deny lists alone', () => {
        install(undefined)
        const root = open()
        for (const index of [3, 4, 5]) {
            click(button(presetRow(root, index), t.presetAdd))
        }
        expect(config().denyPaths).toBeUndefined()
        expect(config().denyTools).toBeUndefined()
        expect(rules()).toHaveLength(3)
    })

    test('(NM) a full deny list gives the too-many text and writes nothing', () => {
        const stored = { v: 1, denyPaths: Array.from({ length: 64 }, (_, i) => `dir${i}`) }
        install(stored)
        const root = open()
        click(button(presetRow(root, 0), t.presetAdd))
        expect(byId(hooksOf(root), 'workspace-hooks-notice').textContent).toBe(t.refusal['too-many'])
        expect(config()).toEqual(stored)
    })
})

describe('an open rule form and a changing workspace list', () => {
    test('R: W-U1 a file written in the same workspace keeps the form and its text, and another workspace starts without a form', async () => {
        const workspace = (id: string) => ({ id, name: id, createdAt: 1, files: [] }) as unknown as UtilityWorkspace
        DBState.db = { utilityWorkspaces: [workspace('w1'), workspace('w2')] } as unknown as Database
        const root = open()
        click(button(hooksOf(root), t.add))
        type(field(form(root), t.nameLabel) as HTMLInputElement, 'half typed')

        expect(commitWorkspaceChange('w1', [{ kind: 'write', path: 'notes.md', text: 'written' }]).ok).toBe(true)
        await settle()

        expect((field(form(root), t.nameLabel) as HTMLInputElement).value).toBe('half typed')

        click(all(root, 'workspace-row')[1])
        await settle()
        expect(maybe(root, 'workspace-hook-form')).toBeNull()
    })
})
