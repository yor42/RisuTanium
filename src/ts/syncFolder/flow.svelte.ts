/**
 * One press of the sync folder: a Sync (with set-up when the folder needs it, its questions, the card and the page cover),
 * or one of clean-up, Check, password change, rename, saving the list of deletes and forgetting the folder. Only one press
 * runs at a time. The password bytes live in the press and are wiped when it ends; the typed text is handed on and never
 * kept. Every end asks `pageHoldsLandedPull()` first, and a page that holds a landed pull ends on the restart screen with
 * the cover kept.
 *
 * The modules of a Sync are loaded with a dynamic import, so importing this file starts none of them.
 */
import { untrack } from 'svelte'
import { language } from '../../lang'
import type { PageSyncOwn } from '../drive/sync/pageDeps'
import type { SyncAnswer } from '../drive/sync/syncAsk'
import type { CheckProgress, CheckResult, SyncCheckInput } from '../drive/sync/syncCheck'
import type { CleanResult, SyncCleanInput } from '../drive/sync/syncClean'
import type { InitResult, RewrapResult, SlotOptions } from '../drive/sync/syncKeys'
import type {
    CleanApplyReply, CleanItem, CleanListReply, PickResult, SyncFolderCommands, SyncFolderStatus, SyncNative, SyncSessionNative,
} from '../drive/sync/syncNative'
import type { PullDeps } from '../drive/sync/syncPull'
import type { PushStop, SyncPhase, SyncWatch } from '../drive/sync/syncPush'
import type { SyncResult, SyncRunInput, SyncStop } from '../drive/sync/syncRun'
import { passwordBytes } from '../drive/rtb/sealed/password'
import { isAndroidTransport } from '../storage/tauriByteTransport'
import { alertTask, backgroundTaskCount, holdPageCover, type TaskHandle } from '../alertTask.svelte'
import { answerFor, type StorePicks } from './answers'
import {
    closeScreen, hostState, openScreen, showScreen, type ScreenAnswer, type SetupMode, type SetupProblem,
} from './hostState.svelte'
import { screenOf, type Answered, type Outcome, type Screen } from './screens'
import { cleanPcName, commitMessage, folderContent, pickWarnings } from './setup'
import {
    appFormats, checkLines, cleanListLine, cleanResultLines, folderText, forgetPrompt, leftOutPrompt, lostKeysPrompt, phoneText,
    lowSpacePrompt, phonePrompt, retryStopText, retryUnlockText, rewrapText, SAVED_LIST_TEXTS, savedListErrorText, screenLine,
    STATUS_TEXTS, thrownText, unsavedPrompt,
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
    check(input: SyncCheckInput): Promise<CheckResult>
    cleanList(input: SyncCleanInput): Promise<CleanResult<CleanListReply>>
    cleanApply(input: SyncCleanInput, items: readonly CleanItem[]): Promise<CleanResult<CleanApplyReply>>
    rewrap(slots: SyncNative, current: Uint8Array, next: Uint8Array, options?: SlotOptions): Promise<RewrapResult>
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
    /** Each of these is ignored while a press runs. */
    cleanUp(): Promise<void>
    check(): Promise<void>
    changePassword(): Promise<void>
    rename(): Promise<void>
    saveList(): Promise<void>
    forget(): Promise<void>
}

export type PressKind = 'sync' | 'choose' | 'clean' | 'check' | 'password' | 'rename' | 'save-list' | 'forget'

const isSync = (kind: PressKind): boolean => kind === 'sync' || kind === 'choose'

type Ending =
    | { readonly kind: 'closed' }
    | { readonly kind: 'result', readonly lines: readonly string[], readonly canceled: boolean }
    | { readonly kind: 'restart', readonly lines: readonly string[] }
    | { readonly kind: 'message', readonly text: string, readonly action: StopAction }

/**
 * `initial` and `locked` offer neither Cancel nor the background. `open` offers both. `repairing` offers only the background:
 * the Cancel of its card is over.
 */
type CardKind = 'initial' | 'open' | 'locked' | 'repairing'

interface CardFace {
    readonly title: string
    readonly steps: readonly string[]
    /** A phone's card carries the line about the screen under its title. */
    readonly keepOpen: boolean
}

const syncFace = (): CardFace => {
    const texts = language.syncFolder
    return { title: texts.cardTitle, steps: [texts.stepSaving, texts.stepChecking, texts.stepUploading, texts.stepFinishing], keepOpen: true }
}

const checkFace = (): CardFace => {
    const texts = language.syncFolder
    return { title: texts.check.cardTitle, steps: [texts.stepSaving, texts.stepChecking, texts.check.stepRepairing], keepOpen: true }
}

/** The card of a command that reports no progress; without one the covered page would look stuck. */
const waitFace = (title: string): CardFace => ({ title, steps: [title], keepOpen: false })

const CLOSED: Ending = { kind: 'closed' }

const message = (text: string): Ending => ({ kind: 'message', text, action: 'ok' })

/** A stop of a clean-up or a Check. */
function stoppedEnding(stop: SyncStop | PushStop): Ending {
    const { text, action } = retryStopText(stop)
    return action === 'restart' ? { kind: 'restart', lines: [text] } : { kind: 'message', text, action }
}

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
    private face: CardFace = syncFace()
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

    constructor(private readonly load: () => Promise<FlowPorts>, private readonly kind: PressKind) {}

    /** Answers the press that the person chose from the last screen, or null. */
    async run(): Promise<PressKind | null> {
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
                ending = await this.toEnding()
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
        const background = kind === 'open' || kind === 'repairing'
        const subtitle = this.face.keepOpen ? screenLine(background) : undefined
        const card = alertTask({
            title: this.face.title,
            ...(subtitle === undefined ? {} : { subtitle }),
            steps: this.face.steps.map(label => ({ label })),
            ...(kind === 'open' ? { onCancel: () => { this.cancelled = true } } : {}),
            ...(background ? { background: true as const } : {}),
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
                    if (this.card === null || this.cardKind !== 'open') {
                        this.openCard('open', 2)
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

    /** The two questions of a phone's upload, asked on the screen the low-space question uses. */
    private readonly phoneQuestions: NonNullable<PageSyncOwn['phone']> = {
        onLostKeys: async names => (await this.askInRun('low-space', lostKeysPrompt(names)) ? 'continue' : 'cancel'),
        onLeftOut: async items => (await this.askInRun('low-space', leftOutPrompt(items)) ? 'continue' : 'cancel'),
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

    /**
     * True once a folder is chosen and, where it needed it, accepted. A pick is saved before its warning shows. `undo` is
     * true only for a press that began with no sync folder: turning down what it chose then forgets it. A folder that was
     * set before the press is never forgotten here.
     */
    private async pickFolder(undo: boolean): Promise<boolean> {
        const folder = this.ports!.folder
        // A folder of this press was chosen, turned down with "Choose another", and is still saved.
        let turnedDown = false
        const forgetTurnedDown = async (): Promise<void> => {
            if (undo && turnedDown) {
                await folder.forget()
            }
        }
        for (;;) {
            let picked: PickResult
            try {
                picked = await folder.pick()
            } catch (error) {
                await forgetTurnedDown()
                throw error
            }
            if (picked.kind === 'cancelled') {
                await forgetTurnedDown()
                return false
            }
            const warnings = pickWarnings(picked)
            if (warnings.length === 0) {
                return true
            }
            const reply = await openScreen({ kind: 'pick-warning', warnings })
            if (reply.kind !== 'warning') {
                if (undo) {
                    await folder.forget()
                }
                return false
            }
            if (reply.choice === 'continue') {
                return true
            }
            turnedDown = true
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
            if (mode === 'name' || mode === 'rename') {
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

    private async toEnding(): Promise<Ending> {
        const ports = await this.load()
        this.ports = ports
        if (ports.landed()) {
            return { kind: 'restart', lines: [thrownText(true).text] }
        }
        switch (this.kind) {
            case 'sync':
                return await this.toSync(false)
            case 'choose':
                return await this.toSync(true)
            case 'clean':
                return await this.cleanUp()
            case 'check':
                return await this.checkAndRepair()
            case 'password':
                return await this.changePassword()
            case 'rename':
                return await this.rename()
            case 'save-list':
                return await this.saveList()
            case 'forget':
                return await this.forget()
        }
    }

    private async toSync(pickFirst: boolean): Promise<Ending> {
        const ports = this.ports!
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
            // A phone's person reads what a sync folder needs before anything is chosen, written or uploaded.
            if (status.state === 'none' && isAndroidTransport()) {
                const reply = await openScreen({ kind: 'low-space', prompt: phonePrompt(), behind: null })
                if (reply.kind !== 'prompt' || !reply.confirmed) {
                    return CLOSED
                }
            }
            // Read before the pick, which itself makes the state bound. An unreadable record may name the very folder picked.
            if (!await this.pickFolder(status.state === 'none')) {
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
            phone: this.phoneQuestions,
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

    // ---- upkeep of a folder that is set up

    /** The status of a folder that is set up and free, or how the press ends without one. */
    private async ready(): Promise<{ readonly status: SyncFolderStatus } | { readonly ending: Ending }> {
        const status = await this.ports!.folder.status()
        const unusable = STATUS_TEXTS[status.state]
        if (unusable !== null) {
            return { ending: message(unusable()) }
        }
        if (status.running) {
            return { ending: message(language.syncFolder.retry.busy) }
        }
        if (status.state === 'none' || !status.paired) {
            return { ending: { kind: 'message', text: language.syncFolder.stop.noFolder, action: 'choose-folder' } }
        }
        return { status }
    }

    /**
     * One command that opens the folder with the password, asked again while it is wrong, under a card that offers nothing.
     * Answers the password that opened it, for the next command of the same press.
     */
    private async unlocked<R>(
        first: Uint8Array, face: CardFace, call: (password: Uint8Array) => Promise<CleanResult<R>>,
    ): Promise<{ readonly reply: R, readonly password: Uint8Array } | { readonly ending: Ending }> {
        let password = first
        for (;;) {
            this.face = face
            this.openCard('locked', 0)
            const result = await call(password)
            this.closeCard()
            this.syncCover()
            if (result.kind === 'done') {
                return { reply: result.reply, password }
            }
            if (result.kind === 'stopped') {
                return { ending: stoppedEnding(result.stop) }
            }
            const { text, retry } = retryUnlockText(result.result)
            if (!retry) {
                return { ending: message(text) }
            }
            const typed = await this.typePassword(text)
            if (typed === null) {
                return { ending: CLOSED }
            }
            password = typed
        }
    }

    private async cleanUp(): Promise<Ending> {
        const ports = this.ports!
        const ready = await this.ready()
        if ('ending' in ready) {
            return ready.ending
        }
        this.inFolder = false
        const first = await this.typePassword(language.syncFolder.setup.passwordPrompt)
        if (first === null) {
            return CLOSED
        }
        const face = waitFace(language.syncFolder.tools.cleanUp)
        const input = (password: Uint8Array): SyncCleanInput =>
            ({ slots: ports.slots, session: ports.session, password, slotOptions: ports.slotOptions })
        const listed = await this.unlocked(first, face, password => ports.cleanList(input(password)))
        if ('ending' in listed) {
            return listed.ending
        }
        const { items, held } = listed.reply
        const line = cleanListLine(listed.reply, ports.formats)
        if (items.length === 0) {
            return message(line ?? language.syncFolder.clean.nothing)
        }
        // A file another version of the app may be able to read is offered, never chosen for the person.
        const reply = await openScreen(
            { kind: 'clean', items, held, line, formats: ports.formats },
            { selected: items.map(item => item.why !== 'body') },
        )
        if (reply.kind !== 'clean' || reply.items.length === 0) {
            return CLOSED
        }
        const applied = await this.unlocked(listed.password, face, password => ports.cleanApply(input(password), reply.items))
        return 'ending' in applied
            ? applied.ending
            : { kind: 'result', lines: cleanResultLines(applied.reply, ports.formats), canceled: false }
    }

    private checkProgress(progress: CheckProgress): 'cancel' | undefined {
        this.card?.setBytes(progress.bytes, progress.totalBytes)
        if (this.cancelled) {
            return 'cancel'
        }
        // The repair comes after the last report, so Cancel is over before anything is written.
        if (progress.done) {
            this.card?.lockCancel()
            this.cardKind = 'repairing'
            this.setStep(2)
        }
        return undefined
    }

    private async checkAndRepair(): Promise<Ending> {
        const ports = this.ports!
        const ready = await this.ready()
        if ('ending' in ready) {
            return ready.ending
        }
        const { status } = ready
        if (status.tag === null) {
            return message(language.syncFolder.retry.error)
        }
        this.inFolder = false
        let password = await this.typePassword(language.syncFolder.setup.passwordPrompt)
        if (password === null) {
            return CLOSED
        }
        const deps = await ports.deps({
            device: { label: status.name ?? status.hostName ?? '', tag: status.tag },
            writer: ports.writer,
            flush: ports.flush,
            finishLanded: ports.finishLanded,
            quietBusy: true,
            phone: this.phoneQuestions,
            onLowSpace: async (needBytes, freeBytes) =>
                (await this.askInRun('low-space', lowSpacePrompt(needBytes, freeBytes, ports.formats, 'upload'))
                    ? 'continue' : 'cancel'),
            askUnsaved: () => this.askInRun('unsaved', unsavedPrompt()),
        })
        this.face = checkFace()
        for (;;) {
            this.cancelled = false
            this.openCard('open', 0)
            this.setNeedsPage(false)
            // Check reads what is saved. The save is asked for first and does not report a failure; the repair writes only
            // content the folder already names, so an older saved state cannot put wrong data there.
            await ports.flush()
            if (this.cancelled) {
                return { kind: 'result', lines: [language.syncFolder.check.canceled], canceled: true }
            }
            this.setStep(1)
            const result = await ports.check({
                slots: ports.slots, session: ports.session, password, slotOptions: ports.slotOptions, deps,
                onProgress: progress => this.checkProgress(progress),
            })
            if (result.kind === 'done') {
                return { kind: 'result', lines: checkLines(result.report, ports.formats), canceled: result.report.cancelled }
            }
            if (result.kind === 'stopped') {
                return stoppedEnding(result.stop)
            }
            const { text, retry } = retryUnlockText(result.result)
            if (!retry) {
                return message(text)
            }
            this.closeCard()
            this.setNeedsPage(true)
            password = await this.typePassword(text)
            if (password === null) {
                return CLOSED
            }
        }
    }

    private async changePassword(): Promise<Ending> {
        const ports = this.ports!
        const ready = await this.ready()
        if ('ending' in ready) {
            return ready.ending
        }
        this.inFolder = false
        let problem: string | null = null
        for (;;) {
            const reply: ScreenAnswer = await openScreen({ kind: 'change-password', problem })
            if (reply.kind !== 'change-password') {
                return CLOSED
            }
            const current = passwordBytes(reply.current)
            const next = passwordBytes(reply.next)
            if (typeof current !== 'string') {
                this.secrets.push(current)
            }
            if (typeof next !== 'string') {
                this.secrets.push(next)
            }
            if (typeof current === 'string' || typeof next === 'string') {
                problem = language.rtbRestorePasswordUnusable
                continue
            }
            this.face = waitFace(language.syncFolder.tools.changePassword)
            this.openCard('locked', 0)
            let result: RewrapResult
            try {
                result = await ports.rewrap(ports.slots, current, next, ports.slotOptions)
            } finally {
                current.fill(0)
                next.fill(0)
            }
            this.closeCard()
            this.syncCover()
            const { text, retry } = rewrapText(result)
            if (!retry) {
                return message(text)
            }
            problem = text
        }
    }

    private async rename(): Promise<Ending> {
        const ready = await this.ready()
        if ('ending' in ready) {
            return ready.ending
        }
        const filled = await this.form('rename', ready.status)
        if (filled === null) {
            return CLOSED
        }
        const { saved } = await this.ports!.folder.setName(filled.name)
        return message(saved ? language.syncFolder.savedList.saved : language.syncFolder.retry.error)
    }

    private async saveList(): Promise<Ending> {
        try {
            const text = SAVED_LIST_TEXTS[await this.ports!.folder.saveRemoved()]
            return text === null ? CLOSED : message(text())
        } catch (error) {
            console.warn('The list of deletes was not saved', codeOf(error) ?? '')
            return message(savedListErrorText(codeOf(error) ?? ''))
        }
    }

    /** Forgetting reads no status, so it is the way out of settings that cannot be read. */
    private async forget(): Promise<Ending> {
        const reply = await openScreen({ kind: 'forget', prompt: forgetPrompt() })
        if (reply.kind === 'prompt' && reply.confirmed) {
            await this.ports!.folder.forget()
        }
        return CLOSED
    }

    private failed(error: unknown): Ending {
        console.warn('The sync folder failed', codeOf(error) ?? '')
        const code = codeOf(error)
        const phone = code === null ? null : phoneText(code)
        if (phone !== null) {
            return { kind: 'message', text: phone.text, action: phone.action }
        }
        if (this.inFolder && code !== null) {
            return message(folderText(code))
        }
        const landed = this.ports?.landed() ?? false
        const { text, action } = landed || isSync(this.kind) ? thrownText(landed) : retryStopText({ code: 'internal' })
        return action === 'restart' ? { kind: 'restart', lines: [text] } : { kind: 'message', text, action }
    }

    // ---- the end

    private async finish(ending: Ending): Promise<PressKind | null> {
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
                    void card.finish({ headline: ending.lines[0] ?? this.face.title, summary: ending.lines.slice(1) })
                }
            } else if (ending.kind === 'message') {
                void card.fail({ headline: ending.text, dataState: 'same' })
            } else {
                card.close()
            }
            this.ended = true
            this.coverPage(false)
            return null
        }
        this.closeCard()
        this.ended = true
        this.coverPage(false)
        if (ending.kind === 'result') {
            await openScreen({ kind: 'result', lines: ending.lines })
        } else if (ending.kind === 'message') {
            const reply = await openScreen({ kind: 'message', text: ending.text, action: ending.action })
            if (reply.kind === 'ok') {
                return ending.action === 'choose-folder' ? 'choose' : ending.action === 'forget' ? 'forget' : null
            }
        }
        return null
    }
}

export function createSyncFlow(load: () => Promise<FlowPorts>): SyncFlow {
    async function start(first: PressKind): Promise<void> {
        if (hostState.running) {
            return
        }
        hostState.running = true
        try {
            let kind: PressKind | null = first
            while (kind !== null) {
                hostState.upkeep = !isSync(kind)
                // What an earlier press said is no longer the last word once another starts.
                hostState.lastResult = null
                kind = await new Press(load, kind).run()
            }
        } finally {
            hostState.running = false
            hostState.upkeep = false
        }
    }
    return {
        press: () => start('sync'),
        chooseFolder: () => start('choose'),
        cleanUp: () => start('clean'),
        check: () => start('check'),
        changePassword: () => start('password'),
        rename: () => start('rename'),
        saveList: () => start('save-list'),
        forget: () => start('forget'),
    }
}

/** The page's own modules, loaded on the first press. */
async function appPorts(): Promise<FlowPorts> {
    const native = await import('../drive/sync/syncNative')
    const keys = await import('../drive/sync/syncKeys')
    const page = await import('../drive/sync/pageDeps')
    const commit = await import('../drive/sync/pullCommit')
    const clean = await import('../drive/sync/syncClean')
    const check = await import('../drive/sync/syncCheck')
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
        check: check.syncCheck,
        cleanList: clean.syncCleanList,
        cleanApply: clean.syncCleanApply,
        rewrap: keys.rewrap,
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

export const pressCleanUp = (): Promise<void> => appFlow.cleanUp()

export const pressCheck = (): Promise<void> => appFlow.check()

export const pressChangePassword = (): Promise<void> => appFlow.changePassword()

export const pressRename = (): Promise<void> => appFlow.rename()

export const pressSaveList = (): Promise<void> => appFlow.saveList()

export const pressForget = (): Promise<void> => appFlow.forget()
