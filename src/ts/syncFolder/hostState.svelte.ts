/**
 * Which screen of the sync folder is open and the promise it answers. One screen at a time. The drafts (the typed PC name and
 * the store picks) live here and not in the component, so a screen that steps aside for another alert comes back with them.
 * No password is ever held here: a set-up form and the password prompt hand the typed text to the answer and nothing keeps it.
 */
import type { SyncAsk } from '../drive/sync/syncAsk'
import type { CleanItem, HeldFile } from '../drive/sync/syncNative'
import type { AskOption, StorePick } from './answers'
import type { DialogText, Formats, PromptText, StopAction } from './texts'

/** `name` asks for the name a set-up still owes, `rename` changes the one this PC has. */
export type SetupMode = 'new' | 'join' | 'name' | 'rename'
export type SetupProblem = 'name' | 'password'

export type ScreenBody =
    | { readonly kind: 'setup', readonly mode: SetupMode, readonly folderLabel: string, readonly problem: SetupProblem | null }
    | { readonly kind: 'pick-warning', readonly warnings: readonly string[] }
    | { readonly kind: 'password', readonly message: string }
    | { readonly kind: 'question', readonly ask: SyncAsk, readonly dialog: DialogText }
    | { readonly kind: 'confirm-empty', readonly ask: SyncAsk, readonly dialog: DialogText }
    /**
     * `behind` is the screen the question is asked on top of. `low-space` draws the prompt of any question about an upload:
     * the room it needs, and the two questions of a phone. It also draws the warning of a phone before it chooses a folder.
     */
    | { readonly kind: 'low-space', readonly prompt: PromptText, readonly behind: 'pulling' | null }
    | { readonly kind: 'unsaved', readonly prompt: PromptText, readonly behind: 'pulling' | null }
    | { readonly kind: 'pulling' }
    /** The list of a clean-up. `line` says why only part of it, or nothing else, is offered. */
    | {
        readonly kind: 'clean', readonly items: readonly CleanItem[], readonly held: readonly HeldFile[], readonly line: string | null,
        readonly formats: Formats,
    }
    /** `problem` says why the last try did not change the password. */
    | { readonly kind: 'change-password', readonly problem: string | null }
    | { readonly kind: 'forget', readonly prompt: PromptText }
    | { readonly kind: 'result', readonly lines: readonly string[] }
    | { readonly kind: 'restart', readonly lines: readonly string[] }
    | { readonly kind: 'message', readonly text: string, readonly action: StopAction }

/** `id` changes with every screen, so a component keys on it and an answer to a gone screen is ignored. */
export type HostScreen = ScreenBody & { readonly id: number }

export type ScreenAnswer =
    | { readonly kind: 'setup', readonly name: string, readonly password: string }
    | { readonly kind: 'warning', readonly choice: 'continue' | 'another' }
    | { readonly kind: 'password', readonly password: string }
    | { readonly kind: 'choice', readonly option: AskOption }
    | { readonly kind: 'prompt', readonly confirmed: boolean }
    /** `items` are the chosen ones, the very objects of the screen. */
    | { readonly kind: 'clean', readonly items: readonly CleanItem[] }
    | { readonly kind: 'change-password', readonly current: string, readonly next: string }
    | { readonly kind: 'ok' }
    | { readonly kind: 'restart' }
    | { readonly kind: 'cancel' }

export interface HostDraft {
    name: string
    picks: Record<string, StorePick>
    /** Which items of a clean-up list are ticked, by their place in the list. */
    selected: boolean[]
}

class HostState {
    screen = $state.raw<HostScreen | null>(null)
    draft = $state<HostDraft>({ name: '', picks: {}, selected: [] })
    /** A press of the sync folder is running. */
    running = $state(false)
    /** The running press is no Sync and no set-up. */
    upkeep = $state(false)
    /** The lines of the last finished press that had a result, until the next press or the page is reloaded. */
    lastResult = $state.raw<readonly string[] | null>(null)
}

export const hostState = new HostState()

let nextId = 0
let pending: { readonly id: number, readonly answer: (value: ScreenAnswer) => void } | null = null

function replace(screen: ScreenBody | null): number {
    const waiting = pending
    pending = null
    const id = ++nextId
    hostState.screen = screen === null ? null : { ...screen, id }
    waiting?.answer({ kind: 'cancel' })
    return id
}

/** Opens a screen and answers what the person pressed; a screen replaced by another answers `cancel`. */
export function openScreen(screen: ScreenBody, draft: Partial<HostDraft> = {}): Promise<ScreenAnswer> {
    const id = replace(screen)
    hostState.draft.name = draft.name ?? ''
    hostState.draft.picks = { ...draft.picks }
    hostState.draft.selected = [...draft.selected ?? []]
    return new Promise(resolve => {
        pending = { id, answer: resolve }
    })
}

/** Shows a screen that takes no answer. */
export function showScreen(screen: ScreenBody): void {
    replace(screen)
}

export function closeScreen(): void {
    replace(null)
}

/** The component's answer to the screen `id`; it closes the screen. A stale id and a screen without an answer are ignored. */
export function answerScreen(id: number, answer: ScreenAnswer): void {
    const waiting = pending
    if (waiting === null || waiting.id !== id) {
        return
    }
    pending = null
    hostState.screen = null
    waiting.answer(answer)
}

export function resetHostStateForTests(): void {
    // A press left over from the last test is abandoned, not answered: it must not run on into the next one.
    pending = null
    closeScreen()
    hostState.draft.name = ''
    hostState.draft.picks = {}
    hostState.draft.selected = []
    hostState.running = false
    hostState.upkeep = false
    hostState.lastResult = null
}
