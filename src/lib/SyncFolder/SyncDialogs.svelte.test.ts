// @vitest-environment jsdom

/**
 * The dialogs of the sync folder, through the real `SyncHost` over `hostState`: first focus, Escape and Back, the arm delay,
 * the store radios, the folded list of differences, the set-up form and its passwords, and the restart and result screens
 * (T1-DIALOGS and the component half of T1-SETUP). Guards: nothing here exists without the components; each rule is
 * falsified by the scratch mutant named beside it.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('../../ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('../../ts/stores.svelte'))

const platform = vi.hoisted(() => ({ android: false }))
vi.mock(import('../../ts/storage/tauriByteTransport'), async (importOriginal) => ({
    ...await importOriginal(),
    isAndroidTransport: () => platform.android,
}))

import { language } from '../../lang'
import { tickFake } from '../../ts/tests/svelteTick.test-helpers'
import { dispatchBack, resetBackHandlersForTests } from '../../ts/backHandlers'
import { answerScreen, hostState, openScreen, resetHostStateForTests, type ScreenAnswer, type ScreenBody } from '../../ts/syncFolder/hostState.svelte'
import type { ChoiceText, DialogText } from '../../ts/syncFolder/texts'
import type { SyncAsk } from '../../ts/drive/sync/syncAsk'
import SyncHost from './SyncHost.svelte'

const ARM_MS = 250
const mounted: Array<ReturnType<typeof mount>> = []

beforeEach(() => {
    vi.useFakeTimers()
    resetBackHandlersForTests()
})

afterEach(async () => {
    platform.android = false
    for (const app of mounted.splice(0)) await unmount(app)
    document.body.replaceChildren()
    resetHostStateForTests()
    resetBackHandlersForTests()
    vi.useRealTimers()
})

async function settle(): Promise<void> {
    for (let round = 0; round < 3; round++) {
        flushSync()
        await tickFake()
        await Promise.resolve()
    }
    flushSync()
}

/** Opens `screen` in a mounted host and answers the promise of the screen. */
async function show(screen: ScreenBody, picks: Record<string, 'mine' | 'synced' | 'later'> = {}, name = ''): Promise<{ answer: Promise<ScreenAnswer> }> {
    mounted.push(mount(SyncHost, { target: document.body, props: {} }))
    const answer = openScreen(screen, { picks, name })
    await settle()
    return { answer }
}

const byPart = <T extends HTMLElement = HTMLElement>(part: string) => document.querySelector<T>(`[data-part="${part}"]`)
const choice = (kind: string) => document.querySelector<HTMLButtonElement>(`[data-choice="${kind}"]`)!
const focused = () => document.activeElement as HTMLElement

function pressKey(key: string, extra: KeyboardEventInit = {}): void {
    focused().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }))
}

async function arm(): Promise<void> {
    await vi.advanceTimersByTimeAsync(ARM_MS + 1)
}

const ASK = { case: 'diverged' } as unknown as SyncAsk

const choiceOf = (kind: ChoiceText['option']['kind'], label: string, patch: Partial<ChoiceText> = {}): ChoiceText => ({
    option: { kind } as ChoiceText['option'], label, sub: null, consequence: '', note: null, danger: false, diff: null, ...patch,
})

function dialogOf(patch: Partial<DialogText> = {}): DialogText {
    return {
        title: 'This PC and Laptop both changed.',
        lines: ['Choose whose data to keep.'],
        stores: [],
        storesNote: null,
        choices: [choiceOf('cancel', language.cancel), choiceOf('use', 'Use', { consequence: 'Replaces.' }), choiceOf('mine', 'Keep')],
        note: 'A note.',
        ...patch,
    }
}

const question = (patch: Partial<DialogText> = {}): ScreenBody => ({ kind: 'question', ask: ASK, dialog: dialogOf(patch) })

const STORE: DialogText['stores'][number] = {
    id: 'plugin-safe', legend: 'Plugin data', note: 'The synced copy is gone.', initial: null,
    picks: [{ pick: 'mine', text: 'This PC copy' }, { pick: 'synced', text: 'Synced copy' }],
}

describe('T1-DIALOGS: questions', () => {
    test('Cancel has the first focus, also over a long dialog, and each choice is described by its consequence (mutant M29)', async () => {
        await show(question({ lines: Array.from({ length: 80 }, (_, i) => `line ${i}`) }))
        expect(focused().textContent?.trim()).toBe(language.cancel)
        const use = choice('use')
        expect(document.getElementById(use.getAttribute('aria-describedby')!)!.textContent).toContain('Replaces.')
        const dialog = byPart('pattern-dialog')!
        expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent).toBe('This PC and Laptop both changed.')
        expect(document.getElementById(dialog.getAttribute('aria-describedby')!)!.textContent).toContain('line 79')
    })

    test('Escape answers Cancel', async () => {
        const { answer } = await show(question())
        pressKey('Escape')
        expect(await answer).toEqual({ kind: 'cancel' })
    })

    test('Back answers Cancel', async () => {
        const { answer } = await show(question())
        expect(dispatchBack()).toBe(true)
        expect(await answer).toEqual({ kind: 'cancel' })
    })

    test('a choice pressed inside the arm delay does nothing, Cancel does not wait, and a held Enter is ignored', async () => {
        const { answer } = await show(question())
        choice('use').click()
        await settle()
        expect(hostState.screen).not.toBeNull()
        await arm()
        const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true })
        choice('use').dispatchEvent(held)
        expect(held.defaultPrevented).toBe(true)
        choice('use').click()
        expect(await answer).toEqual({ kind: 'choice', option: { kind: 'use' } })
    })

    test('Cancel answers at once', async () => {
        const { answer } = await show(question())
        choice('cancel').click()
        expect(await answer).toEqual({ kind: 'cancel' })
    })

    test('a danger choice looks like a danger button, and no other choice does', async () => {
        await show(question({ choices: [choiceOf('cancel', language.cancel), choiceOf('upload-empty', 'Upload', { danger: true })] }))
        expect(choice('upload-empty').getAttribute('data-variant')).toBe('danger')
        expect(choice('cancel').hasAttribute('data-variant')).toBe(false)
    })

    test('the stores are radio groups with a legend; nothing is preselected that the text did not say, and picks reach hostState', async () => {
        await show(question({
            stores: [STORE], storesNote: 'This choice counts only if you keep.',
            choices: [choiceOf('cancel', language.cancel), choiceOf('apply-stores', 'Continue')],
        }))
        const group = byPart('sync-folder-store')!
        expect(group.querySelector('legend')!.textContent).toBe('Plugin data')
        const radios = [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
        expect(radios).toHaveLength(2)
        expect(new Set(radios.map(radio => radio.name)).size).toBe(1)
        expect(radios.map(radio => radio.checked)).toEqual([false, false])
        expect(radios.map(radio => radio.getAttribute('aria-label'))).toEqual(['This PC copy', 'Synced copy'])
        expect(document.body.textContent).toContain('The synced copy is gone.')
        expect(document.body.textContent).toContain('This choice counts only if you keep.')
        radios[1].click()
        await settle()
        expect(hostState.draft.picks).toEqual({ 'plugin-safe': 'synced' })
    })

    test('a button that needs a pick says so and does nothing until one is made', async () => {
        const { answer } = await show(question({
            stores: [STORE], choices: [choiceOf('cancel', language.cancel), choiceOf('apply-stores', 'Continue')],
        }))
        const apply = choice('apply-stores')
        expect(apply.getAttribute('aria-disabled')).toBe('true')
        const reason = apply.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent).join(' ')
        expect(reason).toContain(language.syncFolder.dialog.pickFirst)
        await arm()
        apply.click()
        await settle()
        expect(hostState.screen).not.toBeNull()
        document.querySelector<HTMLInputElement>('input[type="radio"][value="mine"]')!.click()
        await settle()
        expect(choice('apply-stores').hasAttribute('aria-disabled')).toBe(false)
        choice('apply-stores').click()
        expect(await answer).toEqual({ kind: 'choice', option: { kind: 'apply-stores' } })
    })

    test('a list of differences is folded above three lines, and opens with aria-expanded', async () => {
        const diff = { unlisted: null, groups: [{ title: 'Changed on both', lines: ['A', 'B'] }], other: ['Modules', 'Presets'], more: 'and 4 more' }
        await show(question({ choices: [choiceOf('cancel', language.cancel), choiceOf('use', 'Use', { diff })] }))
        const list = () => [...byPart('sync-folder-diff')!.querySelectorAll('li')].map(item => item.textContent)
        expect(list()).toEqual(['A', 'B', 'Modules'])
        const toggle = byPart<HTMLButtonElement>('sync-folder-diff-toggle')!
        expect(toggle.getAttribute('aria-expanded')).toBe('false')
        toggle.click()
        await settle()
        expect(list()).toEqual(['A', 'B', 'Modules', 'Presets', 'and 4 more'])
        expect(byPart('sync-folder-diff-toggle')!.getAttribute('aria-expanded')).toBe('true')
    })

    test('three lines are not folded, and a side that cannot be listed says so', async () => {
        const three = { unlisted: null, groups: [{ title: 'Different', lines: ['A', 'B', 'C'] }], other: [], more: null }
        const none = { unlisted: 'The differences can not be listed.', groups: [], other: [], more: null }
        await show(question({ choices: [choiceOf('cancel', language.cancel), choiceOf('use', 'Use', { diff: three }), choiceOf('mine', 'Keep', { diff: none })] }))
        expect(byPart('sync-folder-diff-toggle')).toBeNull()
        expect(document.body.textContent).toContain('The differences can not be listed.')
    })
})

describe('T1-DIALOGS: questions of a run', () => {
    const prompt = { title: 'Not enough free space.', lines: ['needs 2 GB'], cancel: language.cancel, confirm: 'Continue', danger: false }

    test('low space: Cancel first, Escape is no, the confirm waits for the arm delay', async () => {
        const { answer } = await show({ kind: 'low-space', prompt, behind: null })
        expect(focused().textContent?.trim()).toBe(language.cancel)
        const confirm = byPart<HTMLButtonElement>('sync-folder-confirm')!
        expect(confirm.getAttribute('data-variant')).toBe('confirm')
        confirm.click()
        await settle()
        expect(hostState.screen).not.toBeNull()
        pressKey('Escape')
        expect(await answer).toEqual({ kind: 'prompt', confirmed: false })
    })

    test('after the delay the confirm answers yes', async () => {
        const { answer } = await show({ kind: 'low-space', prompt, behind: null })
        await arm()
        byPart<HTMLButtonElement>('sync-folder-confirm')!.click()
        expect(await answer).toEqual({ kind: 'prompt', confirmed: true })
    })
})

describe('T1-DIALOGS: the restart and result screens', () => {
    test('one button with the focus, Escape and Back do nothing, the other lines are spoken once (mutant M30)', async () => {
        const { answer } = await show({ kind: 'restart', lines: ['This PC now has the data.', 'One step is left.'] })
        const dialog = byPart('pattern-dialog')!
        expect([...dialog.querySelectorAll('button')]).toHaveLength(1)
        expect(focused().textContent?.trim()).toBe(language.syncFolder.restartNow)
        expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)!.textContent).toBe('This PC now has the data.')
        expect(dialog.hasAttribute('aria-describedby')).toBe(false)
        const spoken = byPart('pattern-dialog-announce')!
        expect(spoken.textContent).toBe('')
        await vi.advanceTimersByTimeAsync(1000)
        await settle()
        expect(spoken.textContent).toBe('One step is left.')
        pressKey('Escape')
        expect(dispatchBack()).toBe(true)
        await settle()
        expect(hostState.screen?.kind).toBe('restart')
        focused().click()
        expect(await answer).toEqual({ kind: 'restart' })
    })

    test('a result closes on OK and on Escape', async () => {
        const { answer } = await show({ kind: 'result', lines: ['Up to date.'] })
        expect(focused().textContent?.trim()).toBe(language.alertComp.ok)
        pressKey('Escape')
        expect(await answer).toEqual({ kind: 'ok' })
    })

    test('a message that offers a folder: Cancel and Escape decline, the button chooses', async () => {
        const first = await show({ kind: 'message', text: 'No folder.', action: 'choose-folder' })
        expect(focused().textContent?.trim()).toBe(language.cancel)
        pressKey('Escape')
        expect(await first.answer).toEqual({ kind: 'cancel' })
        const second = openScreen({ kind: 'message', text: 'No folder.', action: 'choose-folder' })
        await settle()
        byPart<HTMLButtonElement>('sync-folder-choose')!.click()
        expect(await second).toEqual({ kind: 'ok' })
    })
})

describe('T1-SETUP (component): the set-up form', () => {
    const form = (mode: 'new' | 'join' | 'name', problem: 'name' | 'password' | null = null): ScreenBody =>
        ({ kind: 'setup', mode, folderLabel: 'sync', problem })

    const field = (part: string) => byPart<HTMLInputElement>(`sync-folder-${part}`)!

    function type(input: HTMLInputElement, text: string): void {
        input.value = text
        input.dispatchEvent(new Event('input', { bubbles: true }))
    }

    const describedBy = (input: HTMLElement) => input.getAttribute('aria-describedby')?.split(' ').map(id => document.getElementById(id)!.textContent).join(' ')

    test('a new folder has both password entries, the offline hint without an app name, and the warnings', async () => {
        await show(form('new'), {}, 'Office')
        expect(focused()).toBe(field('name'))
        expect(field('name').value).toBe('Office')
        expect(field('password').type).toBe('password')
        expect(field('password-again')).not.toBeNull()
        const text = document.body.textContent!
        expect(text).toContain(language.syncFolder.setup.keepOffline)
        expect(text).toContain(language.syncFolder.setup.forgetPassword)
        expect(language.syncFolder.setup.keepOffline).not.toMatch(/Dropbox|OneDrive|Google|iCloud|MEGA|Syncthing/i)
        for (const input of [field('name'), field('password'), field('password-again')]) {
            expect(document.getElementById(input.getAttribute('aria-labelledby')!)!.textContent).not.toBe('')
        }
        byPart<HTMLInputElement>('sync-folder-password-show')!.click()
        await settle()
        expect(field('password').type).toBe('text')
        expect(field('password-again').type).toBe('text')
    })

    const ALREADY = 'Already syncing on another device? Cancel and let your sync app finish first.'

    const description = (): string => {
        const dialog = byPart('pattern-dialog')!
        return document.getElementById(dialog.getAttribute('aria-describedby')!)!.textContent ?? ''
    }

    test('T17 on a phone the form for a new folder says it in its description, and "Set up" still answers', async () => {
        platform.android = true
        const { answer } = await show(form('new'), {}, 'Office')
        expect(description()).toContain(ALREADY)
        type(field('password'), 'correct horse')
        type(field('password-again'), 'correct horse')
        byPart<HTMLButtonElement>('sync-folder-submit')!.click()
        expect(await answer).toEqual({ kind: 'setup', name: 'Office', password: 'correct horse' })
    })

    test.each([
        ['join', true], ['name', true], ['rename', true], ['new', false], ['join', false], ['name', false], ['rename', false],
    ] as const)('T17 the form "%s" does not say it (phone %s)', async (mode, android) => {
        platform.android = android
        await show({ kind: 'setup', mode, folderLabel: 'sync', problem: null })
        expect(document.body.textContent).not.toContain(ALREADY)
    })

    test('a join has one password entry, and only the name form has none', async () => {
        await show(form('join'))
        expect(field('password-again')).toBeNull()
        expect(document.body.textContent).toContain(language.syncFolder.setup.joinHint)
        void openScreen(form('name'))
        await settle()
        expect(byPart('sync-folder-password')).toBeNull()
        expect(byPart('sync-folder-offline')).toBeNull()
        expect(byPart('sync-folder-submit')!.textContent?.trim()).toBe(language.syncFolder.continueButton)
    })

    test('a bad entry stays, is described and takes the focus; Enter submits, not during IME input', async () => {
        const { answer } = await show(form('new'))
        type(field('password'), 'first one')
        type(field('password-again'), 'second one')
        byPart<HTMLButtonElement>('sync-folder-submit')!.click()
        await settle()
        expect(describedBy(field('name'))).toContain(language.syncFolder.setup.nameRule)
        expect(focused()).toBe(field('name'))
        expect(field('password').value).toBe('first one')

        type(field('name'), 'Office')
        byPart<HTMLButtonElement>('sync-folder-submit')!.click()
        await settle()
        expect(describedBy(field('password-again'))).toContain(language.settingsShellDataEncryptMismatch)
        expect(focused()).toBe(field('password-again'))

        type(field('password-again'), 'first one')
        const composing = new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })
        field('password-again').dispatchEvent(composing)
        await settle()
        expect(hostState.screen).not.toBeNull()
        field('password-again').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
        expect(await answer).toEqual({ kind: 'setup', name: 'Office', password: 'first one' })
    })

    test('a password that was typed is cleared on submit and on cancel, and is not in hostState', async () => {
        const { default: SyncSetupDialog } = await import('./SyncSetupDialog.svelte')
        const answers: ScreenAnswer[] = []
        for (const action of ['submit', 'cancel'] as const) {
            const target = document.createElement('div')
            document.body.appendChild(target)
            mounted.push(mount(SyncSetupDialog, {
                target,
                props: {
                    screen: { kind: 'setup', mode: 'join', folderLabel: 'sync', problem: null, id: 1 },
                    onanswer: (reply: ScreenAnswer) => answers.push(reply),
                },
            }))
            hostState.draft.name = 'Office'
            await settle()
            const password = target.querySelector<HTMLInputElement>('[data-part="sync-folder-password"]')!
            type(password, 'secret words')
            await settle()
            expect(JSON.stringify(hostState.draft)).not.toContain('secret words')
            target.querySelector<HTMLButtonElement>(`[data-part="sync-folder-${action}"]`)!.click()
            await settle()
            expect(password.value, action).toBe('')
        }
        expect(answers).toEqual([{ kind: 'setup', name: 'Office', password: 'secret words' }, { kind: 'cancel' }])
        answerScreen(1, { kind: 'cancel' })
    })

    test('a join refuses a password the format cannot use, and the flow problem shows', async () => {
        await show(form('join', 'password'), {}, 'Office')
        expect(describedBy(field('password'))).toContain(language.rtbRestorePasswordUnusable)
        byPart<HTMLButtonElement>('sync-folder-submit')!.click()
        await settle()
        expect(hostState.screen).not.toBeNull()
    })

    test('the warnings of a picked folder: Cancel first, another and continue', async () => {
        const first = await show({ kind: 'pick-warning', warnings: ['A whole drive.', 'Downloads are here.'] })
        expect(focused().textContent?.trim()).toBe(language.cancel)
        expect(document.body.textContent).toContain('Downloads are here.')
        byPart<HTMLButtonElement>('sync-folder-another')!.click()
        expect(await first.answer).toEqual({ kind: 'warning', choice: 'another' })
        const second = openScreen({ kind: 'pick-warning', warnings: ['A whole drive.'] })
        await settle()
        byPart<HTMLButtonElement>('sync-folder-continue')!.click()
        expect(await second).toEqual({ kind: 'warning', choice: 'continue' })
    })

    test('the password prompt answers what was typed', async () => {
        const { answer } = await show({ kind: 'password', message: 'Type it.' })
        type(byPart<HTMLInputElement>('password-prompt-field')!, 'typed words')
        byPart<HTMLButtonElement>('password-prompt-ok')!.click()
        expect(await answer).toEqual({ kind: 'password', password: 'typed words' })
        expect(byPart('password-prompt-root')).toBeNull()
    })
})
