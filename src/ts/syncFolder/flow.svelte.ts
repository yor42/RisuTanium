/**
 * One press of the sync folder: set-up when the folder needs it, then the runs of a Sync with their questions, the card and
 * the page cover. Only one press runs at a time. The password bytes live in the press and are wiped when it ends; the typed
 * text is handed on and never kept. Every end asks `pageHoldsLandedPull()` first, and a page that holds a landed pull ends
 * on the restart screen with the cover kept.
 *
 * The modules of a Sync are loaded with a dynamic import, so importing this file starts none of them.
 */
import { untrack } from 'svelte'
import { language } from '../../lang'
import type { PageSyncOwn } from '../drive/sync/pageDeps'
import type { SyncAnswer } from '../drive/sync/syncAsk'
import type { InitResult, SlotOptions } from '../drive/sync/syncKeys'
import type { SyncFolderCommands, SyncFolderStatus, SyncNative, SyncSessionNative } from '../drive/sync/syncNative'
import type { PullDeps } from '../drive/sync/syncPull'
import type { SyncPhase, SyncWatch } from '../drive/sync/syncPush'
import type { SyncResult, SyncRunInput } from '../drive/sync/syncRun'
import { passwordBytes } from '../drive/rtb/sealed/password'
import { alertTask, backgroundTaskCount, holdPageCover, type TaskHandle } from '../alertTask.svelte'
import { answerFor, type StorePicks } from './answers'
import {
    closeScreen, hostState, openScreen, showScreen, type ScreenAnswer, type SetupMode, type SetupProblem,
} from './hostState.svelte'
import { screenOf, type Answered, type Outcome, type Screen } from './screens'
import { cleanPcName, commitMessage, folderContent, pickWarnings } from './setup'
import {
    appFormats, folderText, lowSpacePrompt, STATUS_TEXTS, thrownText, unsavedPrompt,
    type DialogText, type Formats, type LowSpaceSide, type PromptText, type StopAction,
} from './texts'

/** What a press reaches outside itself. */
export interface FlowPorts {
    readonly folder: SyncFolderCommands
    readonly slots: SyncNative
    readonly session: SyncSessionNative
    init(slots: SyncNative, password: Uint8Array, options?: SlotOptions): Promise<InitResult>
    deps(own: PageSyncOwn): Promise<PullDeps>
    run(input: SyncRunInput): Promise<SyncResult>
    landed(): boolean
    readonly flush: PullDeps['flush']
    readonly finishLanded: PullDeps['finishLanded']
    askPassword(message: string): Promise<string | null>
    restart(): Promise<void>
    readonly writer: string
    readonly formats: Formats
    readonly slotOptions?: SlotOptions
}

export interface SyncFlow {
    /** Sync, "Choose a folder" or "Finish set-up", by what the folder needs. Ignored while a press runs. */
    press(): Promise<void>
    /** Picks another folder and sets it up. Ignored while a press runs. */
    chooseFolder(): Promise<void>
}

type Ending =
    | { readonly kind: 'closed' }
    | { readonly kind: 'result', readonly lines: readonly string[], readonly canceled: boolean }
    | { readonly kind: 'restart', readonly lines: readonly string[] }
    | { readonly kind: 'message', readonly text: string, readonly action: StopAction }

/** `initial` covers the save and the folder check; only `upload` offers Cancel and the background. */
type CardKind = 'initial' | 'upload' | 'locked'

const CLOSED: Ending = { kind: 'closed' }

const message = (text: string): Ending => ({ kind: 'message', text, action: 'ok' })

/** The codes and counts of a run, without a name or a path. */
export function runLine(outcome: Outcome): string {
    if (outcome.kind === 'threw') {
        return 'sync threw'
    }
    const { result } = outcome
    switch (result.kind) {
        case 'declined':
            return 'sync declined'
        case 'unlock':
            return `sync unlock ${result.result.kind}`
        case 'ask':
            return `sync ask ${result.ask.case}`
        case 'stopped':
            return `sync stopped ${result.stop.code} items=${result.stop.items?.length ?? 0} count=${result.stop.count ?? 0}`
        case 'done': {
            const { did } = result
            const sweep = did.sweep
            const retention = sweep?.retention
            const omitted = did.omitted.reduce((sum, entry) => sum + entry.count, 0)
            return [
                `sync done ${did.action}`,
                `sweep=${sweep?.stop ?? '-'}`,
                `retention=${retention?.stop ?? '-'}`,
                `deleted=${retention?.deleted ?? 0}`,
                `omitted=${omitted}`,
                `units=${did.omittedUnits?.length ?? '-'}`,
                `held=${did.held.length}`,
                `repaired=${did.repair?.repaired ?? 0}`,
                `gone=${did.repair?.gone ?? 0}`,
            ].join(' ')
        }
    }
}

function codeOf(error: unknown): string | null {
    return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : null
}

function initialPicks(dialog: DialogText): StorePicks {
    return Object.fromEntries(dialog.stores.flatMap(store => (store.initial === null ? [] : [[store.id, store.initial] as const])))
}

class Press {
    private ports: FlowPorts | null = null
    private readonly secrets: Uint8Array[] = []
    private releaseCover: (() => void) | null = null
    private stopWatching: (() => void) | null = null
    private ended = false
    private card: TaskHandle | null = null
    private cardKind: CardKind = 'initial'
    private step = 0
    private cancelled = false
    /** A screen of the sync needs the page covered, so a card in the background does not uncover it. */
    private needsPage = true
    private pulling = false
    /** Whose room a low-space question is about: a pull fills this PC, an upload the drive of the sync folder. */
    private lowSide: LowSpaceSide = 'upload'
    private pendingName: string | null = null
    private last: Outcome | null = null
    /** True while a call of the folder commands or the set-up is the last thing that could throw. */
    private inFolder = true

    constructor(private readonly load: () => Promise<FlowPorts>) {}

    /** Answers true when the person chose to pick a folder from the last screen. */
    async run(pickFirst: boolean): Promise<boolean> {
        this.coverPage(true)
        this.stopWatching = $effect.root(() => {
            $effect(() => {
                backgroundTaskCount()
                untrack(() => this.syncCover())
            })
        })
        try {
            let ending: Ending
            try {
                ending = await this.toEnding(pickFirst)
            } catch (error) {
                ending = this.failed(error)
            } finally {
                for (const secret of this.secrets) {
                    secret.fill(0)
                }
                if (import.meta.env.DEV && this.last !== null) {
                    console.log(runLine(this.last))
                }
            }
            this.closePulling()
            if (ending.kind !== 'restart' && (this.ports?.landed() ?? false)) {
                ending = { kind: 'restart', lines: [thrownText(true).text] }
            }
            return await this.finish(ending)
        } finally {
            this.ended = true
            this.stopWatching()
            this.closeCard()
            this.coverPage(false)
        }
    }

    // ---- cover, card and screens

    private coverPage(on: boolean): void {
        if (on && this.releaseCover === null) {
            this.releaseCover = holdPageCover()
        } else if (!on && this.releaseCover !== null) {
            this.releaseCover()
            this.releaseCover = null
        }
    }

    /** The page is uncovered only while a card in the background runs and no screen needs the page. */
    private syncCover(): void {
        if (!this.ended) {
            this.coverPage(!(this.card !== null && this.card.inBackground && !this.needsPage))
        }
    }

    private setNeedsPage(needs: boolean): void {
        this.needsPage = needs
        this.syncCover()
    }

    private openCard(kind: CardKind, step: number): void {
        const texts = language.syncFolder
        const card = alertTask({
            title: texts.cardTitle,
            steps: [texts.stepSaving, texts.stepChecking, texts.stepUploading, texts.stepFinishing].map(label => ({ label })),
            ...(kind === 'upload' ? { onCancel: () => { this.cancelled = true }, background: true as const } : {}),
        })
        this.card = card
        this.cardKind = kind
        this.step = step
        card.setStep(step)
    }

    private closeCard(): void {
        this.card?.close()
        this.card = null
    }

    private setStep(step: number): void {
        this.step = step
        this.card?.setStep(step)
    }

    private closePulling(): void {
        if (this.pulling) {
            this.pulling = false
            closeScreen()
        }
    }

    // ---- what the run tells

    private readonly watch: SyncWatch = {
        phase: async (phase: SyncPhase) => {
            switch (phase) {
                case 'check':
                    this.lowSide = 'upload'
                    await this.saveName()
                    this.setStep(1)
                    break
                case 'upload':
                    this.lowSide = 'upload'
                    this.closePulling()
                    this.setNeedsPage(false)
                    // A second build of the same upload keeps its card, which may be in the background.
                    if (this.card === null || this.cardKind !== 'upload') {
                        this.openCard('upload', 2)
                    }
                    break
                case 'publish':
                    this.card?.lockCancel()
                    this.cardKind = 'locked'
                    this.setStep(3)
                    break
                case 'pull':
                    this.lowSide = 'pull'
                    this.closeCard()
                    this.pulling = true
                    showScreen({ kind: 'pulling' })
                    this.setNeedsPage(true)
                    break
                case 'store':
                    this.setStep(3)
                    this.card?.withdrawBackground()
                    this.setNeedsPage(true)
                    break
                case 'replace':
                    break
            }
        },
        upload: progress => {
            this.card?.setBytes(progress.bytes, progress.totalBytes)
            return this.cancelled ? 'cancel' : undefined
        },
    }

    private async saveName(): Promise<void> {
        const name = this.pendingName
        if (name === null || this.ports === null) {
            return
        }
        try {
            if ((await this.ports.folder.setName(name)).saved) {
                this.pendingName = null
            }
        } catch (error) {
            // The name is asked again at the next press; the Sync goes on.
            console.warn('The PC name was not saved', codeOf(error) ?? '')
        }
    }

    /** A question the run waits on. The card or the pull screen comes back after it. */
    private async askInRun(kind: 'low-space' | 'unsaved', prompt: PromptText): Promise<boolean> {
        const behind = this.pulling ? 'pulling' as const : null
        const hidden = this.card !== null && !this.card.inBackground ? { kind: this.cardKind, step: this.step } : null
        if (hidden !== null) {
            this.closeCard()
        }
        const before = this.needsPage
        this.setNeedsPage(true)
        const reply = await openScreen({ kind, prompt, behind })
        if (behind !== null) {
            showScreen({ kind: 'pulling' })
        } else if (hidden !== null) {
            this.openCard(hidden.kind, hidden.step)
        }
        this.setNeedsPage(before)
        return reply.kind === 'prompt' && reply.confirmed
    }

    // ---- set-up and password

    private async typePassword(prompt: string): Promise<Uint8Array | null> {
        let text = prompt
        for (;;) {
            const typed = await this.ports!.askPassword(text)
            if (typed === null) {
                return null
            }
            const bytes = passwordBytes(typed)
            if (typeof bytes !== 'string') {
                this.secrets.push(bytes)
                return bytes
            }
            text = language.rtbRestorePasswordUnusable
        }
    }

    /** True once a folder is chosen and, where it needed it, accepted. */
    private async pickFolder(): Promise<boolean> {
        for (;;) {
            const picked = await this.ports!.folder.pick()
            if (picked.kind === 'cancelled') {
                return false
            }
            const warnings = pickWarnings(picked)
            if (warnings.length === 0) {
                return true
            }
            const reply = await openScreen({ kind: 'pick-warning', warnings })
            if (reply.kind !== 'warning') {
                return false
            }
            if (reply.choice === 'continue') {
                return true
            }
        }
    }

    /** The name and, unless only the name is asked, the password of the set-up form; null when the person cancels. */
    private async form(mode: SetupMode, status: SyncFolderStatus): Promise<{ name: string, password: Uint8Array | null } | null> {
        let problem: SetupProblem | null = null
        let typed = status.name ?? status.hostName ?? ''
        for (;;) {
            const reply: ScreenAnswer = await openScreen(
                { kind: 'setup', mode, folderLabel: status.label ?? '', problem },
                { name: typed },
            )
            if (reply.kind !== 'setup') {
                return null
            }
            typed = reply.name
            const name = cleanPcName(reply.name)
            if (name === null) {
                problem = 'name'
                continue
            }
            if (mode === 'name') {
                return { name, password: null }
            }
            const password = passwordBytes(reply.password)
            if (typeof password === 'string') {
                problem = 'password'
                continue
            }
            this.secrets.push(password)
            return { name, password }
        }
    }

    // ---- the press

    private async toEnding(pickFirst: boolean): Promise<Ending> {
        const ports = await this.load()
        this.ports = ports
        if (ports.landed()) {
            return { kind: 'restart', lines: [thrownText(true).text] }
        }
        let status = await ports.folder.status()
        const unusable = STATUS_TEXTS[status.state]
        // Choosing a folder writes a new record over one that cannot be read, so it is the way out of that state.
        if (unusable !== null && !(pickFirst && status.state === 'unreadable')) {
            return message(unusable())
        }
        if (status.running) {
            return message(language.syncFolder.stop.busy)
        }
        let setUp = false
        if (pickFirst || status.state === 'none') {
            if (!await this.pickFolder()) {
                return CLOSED
            }
            status = await ports.folder.status()
            setUp = true
        } else if (!status.paired) {
            setUp = true
        }
        let mode: SetupMode | null = null
        if (setUp) {
            const content = folderContent((await ports.slots.initBegin()).state)
            if (content.kind === 'message') {
                return message(content.text)
            }
            mode = content.mode
        } else if (status.name === null) {
            mode = 'name'
        }
        let password: Uint8Array | null = null
        if (mode !== null) {
            const filled = await this.form(mode, status)
            if (filled === null) {
                return CLOSED
            }
            this.pendingName = filled.name
            password = filled.password
        }
        if (password !== null && mode === 'new') {
            this.openCard('initial', 1)
            const made = await ports.init(ports.slots, password, ports.slotOptions)
            if (made.kind === 'created') {
                made.fk.fill(0)
            } else {
                const text = commitMessage(made.kind === 'failed' ? 'verify' : made.state)
                if (text !== null) {
                    return message(text)
                }
            }
            this.closeCard()
        }
        const label = this.pendingName ?? status.name
        const tag = status.tag
        if (label === null || tag === null) {
            return message(language.syncFolder.stop.error)
        }
        if (password === null) {
            password = await this.typePassword(language.syncFolder.setup.passwordPrompt)
            if (password === null) {
                return CLOSED
            }
        }
        return await this.sync(label, tag, password)
    }

    private async sync(label: string, tag: string, first: Uint8Array): Promise<Ending> {
        const ports = this.ports!
        this.inFolder = false
        const deps = await ports.deps({
            device: { label, tag },
            writer: ports.writer,
            flush: ports.flush,
            finishLanded: ports.finishLanded,
            quietBusy: true,
            watch: this.watch,
            onLowSpace: async (needBytes, freeBytes) =>
                (await this.askInRun('low-space', lowSpacePrompt(needBytes, freeBytes, ports.formats, this.lowSide))
                    ? 'continue' : 'cancel'),
            askUnsaved: () => this.askInRun('unsaved', unsavedPrompt()),
        })
        let password = first
        let answer: SyncAnswer | undefined
        let answered: Answered | null = null
        let minePicks: StorePicks = {}
        for (;;) {
            this.cancelled = false
            this.openCard('initial', 0)
            this.setNeedsPage(true)
            let outcome: Outcome
            try {
                outcome = {
                    kind: 'result',
                    result: await ports.run({
                        slots: ports.slots, session: ports.session, password, slotOptions: ports.slotOptions, deps,
                        ...(answer === undefined ? {} : { answer }),
                    }),
                }
            } catch (error) {
                console.warn('The Sync threw', codeOf(error) ?? '')
                outcome = { kind: 'threw' }
            }
            this.last = outcome
            this.closePulling()
            this.needsPage = true
            const screen: Screen = screenOf(outcome, { landed: ports.landed(), answered, thisName: label, formats: ports.formats })
            switch (screen.kind) {
                case 'closed':
                    return CLOSED
                case 'restart':
                    return screen
                case 'result': {
                    const canceled = outcome.kind === 'result' && outcome.result.kind === 'stopped'
                    return { kind: 'result', lines: screen.lines, canceled }
                }
                case 'message':
                    return screen
                case 'password': {
                    this.closeCard()
                    this.syncCover()
                    const typed = await this.typePassword(screen.wrong)
                    if (typed === null) {
                        return CLOSED
                    }
                    password = typed
                    break
                }
                case 'question':
                case 'confirm-empty': {
                    this.closeCard()
                    this.syncCover()
                    const { ask, dialog, kind } = screen
                    let picks: StorePicks = initialPicks(dialog)
                    let sent: SyncAnswer | null = null
                    while (sent === null) {
                        const reply = await openScreen({ kind, ask, dialog }, { picks })
                        if (reply.kind !== 'choice' || reply.option.kind === 'cancel') {
                            return CLOSED
                        }
                        picks = { ...hostState.draft.picks }
                        sent = answerFor(ask, reply.option, reply.option.kind === 'upload-empty' ? minePicks : picks)
                        // The store question with nothing decided asks again, with what was picked.
                        if (sent === null && reply.option.kind !== 'apply-stores') {
                            return CLOSED
                        }
                        if (reply.option.kind === 'mine') {
                            minePicks = picks
                        }
                    }
                    answer = sent
                    answered = { ask, answer: sent }
                    break
                }
            }
        }
    }

    private failed(error: unknown): Ending {
        console.warn('The sync folder failed', codeOf(error) ?? '')
        const code = codeOf(error)
        if (this.inFolder && code !== null) {
            return message(folderText(code))
        }
        const { text, action } = thrownText(this.ports?.landed() ?? false)
        return action === 'restart' ? { kind: 'restart', lines: [text] } : { kind: 'message', text, action }
    }

    // ---- the end

    private async finish(ending: Ending): Promise<boolean> {
        if (ending.kind === 'restart') {
            this.closeCard()
            this.setNeedsPage(true)
            // Nothing on the page may be used again, so the screen stays until a restart takes the page away.
            for (;;) {
                const reply = await openScreen({ kind: 'restart', lines: ending.lines })
                if (reply.kind === 'restart') {
                    try {
                        await this.ports!.restart()
                    } catch (error) {
                        console.warn('The restart failed', codeOf(error) ?? '')
                    }
                }
            }
        }
        if (ending.kind === 'result') {
            hostState.lastResult = ending.lines
        }
        const card = this.card
        if (card !== null && card.inBackground) {
            this.card = null
            if (ending.kind === 'result') {
                if (ending.canceled) {
                    void card.settleCancel(ending.lines)
                } else {
                    void card.finish({ headline: ending.lines[0] ?? language.syncFolder.cardTitle, summary: ending.lines.slice(1) })
                }
            } else if (ending.kind === 'message') {
                void card.fail({ headline: ending.text, dataState: 'same' })
            } else {
                card.close()
            }
            this.ended = true
            this.coverPage(false)
            return false
        }
        this.closeCard()
        this.ended = true
        this.coverPage(false)
        if (ending.kind === 'result') {
            await openScreen({ kind: 'result', lines: ending.lines })
        } else if (ending.kind === 'message') {
            const reply = await openScreen({ kind: 'message', text: ending.text, action: ending.action })
            return ending.action === 'choose-folder' && reply.kind === 'ok'
        }
        return false
    }
}

export function createSyncFlow(load: () => Promise<FlowPorts>): SyncFlow {
    async function start(pickFirst: boolean): Promise<void> {
        if (hostState.running) {
            return
        }
        hostState.running = true
        try {
            let pick = pickFirst
            while (await new Press(load).run(pick)) {
                pick = true
            }
        } finally {
            hostState.running = false
        }
    }
    return { press: () => start(false), chooseFolder: () => start(true) }
}

/** The page's own modules, loaded on the first press. */
async function appPorts(): Promise<FlowPorts> {
    const native = await import('../drive/sync/syncNative')
    const keys = await import('../drive/sync/syncKeys')
    const page = await import('../drive/sync/pageDeps')
    const commit = await import('../drive/sync/pullCommit')
    const reload = await import('../drive/restoreReload')
    const guard = await import('../reloadGuard')
    const database = await import('../storage/database.svelte')
    return {
        folder: native.tauriSyncFolderCommands,
        slots: native.tauriSyncNative,
        session: native.tauriSyncSessionNative,
        init: keys.initFolder,
        deps: page.syncPageDeps,
        run: page.syncOnPage,
        landed: commit.pageHoldsLandedPull,
        flush: page.savePageQuietly,
        finishLanded: page.keepLandedPage,
        askPassword: async message => {
            const reply = await openScreen({ kind: 'password', message })
            return reply.kind === 'password' ? reply.password : null
        },
        restart: async () => {
            guard.markAppInitiatedReload()
            await reload.reloadAfterRestore()
        },
        writer: database.appVer,
        formats: appFormats(),
    }
}

/** The state of the sync folder of this PC, for the row of the Data page. */
export async function readFolderStatus(): Promise<SyncFolderStatus> {
    const { tauriSyncFolderCommands } = await import('../drive/sync/syncNative')
    return await tauriSyncFolderCommands.status()
}

/** The chunk of the screens, which a press loads before anything starts. The import is here, not in the row, because the
 *  Settings screen does not render those screens: App.svelte mounts them. */
export const loadSyncHost = () => import('../../lib/SyncFolder/SyncHost.svelte')

const appFlow = createSyncFlow(appPorts)

export const pressSync = (): Promise<void> => appFlow.press()

export const chooseAnotherFolder = (): Promise<void> => appFlow.chooseFolder()
