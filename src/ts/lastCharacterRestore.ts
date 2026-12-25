import { get, toStore, type Readable } from 'svelte/store'
import { chatSurface } from '../lib/ChatScreens/chatSurface.svelte'
import { utilityOpen } from '../lib/Utility/utilityGate'
import { homeView } from '../lib/UI/Home/homeView.svelte'
import { restoreInProgress } from './drive/restoreInProgress'
import { getDatabase } from './storage/database.svelte'
import { getPageStorageMode } from './storage/pageStorageMode'
import { botMakerMode, CustomGUISettingMenuStore, OpenRealmStore, PlaygroundStore, selectedCharID, settingsOpen, alertStore } from './stores.svelte'
import { studioOpen } from './studio/studioOpen'
import { charGridOpen } from './charGridOpen'
import { busyKinds } from './process/memory/busyActions'
import { changeCharGeneration, supersedeChangeChar, type ChangeCharOutcome } from './characters'
import { changeCharOrAlert } from './characterPick'
import { readLastChaId, recordDecision, resolveRestoreIndex, writeLastChaId } from './lastCharacterMemory'
import { noticeShowing } from './alertPrompts'
import { taskShown } from './alertTask.svelte'
import { anyRunWaiting } from './gui/rowBodySettle'
import { isColdChat } from './process/coldstorageData'
import { registerLeaveFlush } from './process/leaveFlush'

/**
 * Opens the character this device was last left in, once, at the end of boot, and keeps the memory of
 * where the user is. The restore is the ordinary pick path (`changeCharOrAlert` with `keepInteraction` and
 * `quiet`), so an archived character or group is restored first and a refused restore stays silent: every
 * way the restore can end other than a selection leaves the memory as it was, unless something else was
 * selected meanwhile; that selection then decides the memory.
 *
 * A chat is remembered only once it has opened, so a chat whose rendering kills the page is not opened by
 * itself again. The restore forgets the id before it picks and writes it back when the pick ends and
 * nothing was selected. A chat the restore opened is remembered again only after it is used: a press, a
 * key, a wheel or leaving the page.
 *
 * A restore never wins over the user. It starts only when nothing has taken the app off Home, and while it
 * waits (an archived character is read first) it is superseded through `changeChar`'s own generation the
 * moment a Home-level surface opens. That rule is "every Home surface opened without a selection change":
 * adding such a surface means adding it to `armWatchers` and to `guardHolds`.
 */

export type RestoreEnd = 'skipped' | 'read-only' | 'selected' | 'superseded' | 'gone' | 'failed' | 'error'

export interface RestorePickOptions {
    keepInteraction: boolean
    quiet: boolean
}

/** Everything the restore reads or does, so a test can drive each guard clause and each arrival. */
export interface RestoreDeps {
    readOnlyPage(): boolean
    storedChaId(): string | null
    characters(): readonly unknown[] | undefined
    characterAt(index: number): unknown
    didFirstSetup(): boolean
    botSettingAtStart(): boolean
    botMakerMode: Readable<boolean>
    selectedCharID: Readable<number>
    settingsOpen: Readable<boolean>
    studioOpen: Readable<boolean>
    customGuiMenu: Readable<boolean>
    playground: Readable<number>
    utilityOpen: Readable<boolean>
    realmStore: Readable<boolean>
    /** The App-level character grid the Sidebar rail opens, which replaces the sidebar without a selection change. */
    charGrid: Readable<boolean>
    /** The Home library engaged this visit (opened, requested or touched): `isOpen` is the plain answer, `watch` the readable that follows it. */
    library: { isOpen(): boolean, watch(): Readable<boolean> }
    restoreInProgress(): boolean
    busyKinds(): readonly string[]
    alertType(): string
    /**
     * True while a task card is in the slot, running or waiting for its answer. A task is not an alert, so `alertType`
     * reads `none` under it, and an import result waiting for OK holds no busy entry.
     */
    taskShown(): boolean
    /** True while the alert on screen is a boot notice from the notice queue, which never takes the app off Home. */
    bootNoticeShowing(): boolean
    realmLinkInUrl(): boolean
    pick(index: number, options: RestorePickOptions): Promise<ChangeCharOutcome | 'error'>
    generation(): number
    supersede(): void
    write(chaId: string | null): void
    /** True once the selected chat shows its messages and no message body is still waiting for a result. */
    chatOpened(): boolean
    /** Calls `callback` on each use of the app (a press, a key, a wheel, leaving the page); returns the remover. */
    onUse(callback: () => void): () => void
}

/**
 * The alert types a restore may start under: none, or a toast that sits beside the screen. A boot notice from the
 * notice queue is quiet too (`bootNoticeShowing`): it is informational and stays until its own OK, so waiting for
 * it would hold the restore behind a notice that does not block the boot.
 */
const QUIET_ALERT_TYPES: ReadonlySet<string> = new Set(['none', 'toast'])

/** How often the recorder asks whether the chat being opened has opened. */
const OPEN_CHECK_MS = 500

/** The message lists of the classic screen and of the shell. */
const MESSAGE_LIST_SELECTOR = '[data-part="chat-messages"], [data-part="chat-message-list"]'

/** The DOM events that count as use. `scroll` is absent: opening a chat scrolls the list by itself. */
const USE_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const

function liveChatOpened(): boolean {
    if (anyRunWaiting()) {
        return false
    }
    if (document.querySelector(MESSAGE_LIST_SELECTOR) === null || chatSurface.hidden) {
        return false
    }
    const character = getDatabase().characters?.[get(selectedCharID)]
    return !!character && !isColdChat(character.chats?.[character.chatPage])
}

function liveOnUse(callback: () => void): () => void {
    for (const type of USE_EVENTS) {
        document.addEventListener(type, callback, { capture: true, passive: true })
    }
    const stopLeave = registerLeaveFlush(callback)
    return () => {
        stopLeave()
        for (const type of USE_EVENTS) {
            document.removeEventListener(type, callback, { capture: true })
        }
    }
}

/** The sources are read when used, so a harness that mocks only part of a module is untouched until a restore is due. */
function productionDeps(): RestoreDeps {
    return {
        readOnlyPage: () => getPageStorageMode().kind === 'read-only',
        storedChaId: () => readLastChaId(),
        characters: () => getDatabase().characters,
        characterAt: (index) => getDatabase().characters?.[index],
        didFirstSetup: () => getDatabase().didFirstSetup === true,
        botSettingAtStart: () => !!getDatabase().botSettingAtStart,
        get botMakerMode() { return botMakerMode },
        get selectedCharID() { return selectedCharID },
        get settingsOpen() { return settingsOpen },
        get studioOpen() { return studioOpen },
        get customGuiMenu() { return CustomGUISettingMenuStore },
        get playground() { return PlaygroundStore },
        get utilityOpen() { return utilityOpen },
        get realmStore() { return OpenRealmStore },
        get charGrid() { return charGridOpen },
        library: {
            isOpen: () => homeView.libraryEngaged,
            // `homeView` is rune state, not a store: the readable follows it through a microtask flush.
            watch: () => toStore(() => homeView.libraryEngaged),
        },
        restoreInProgress: () => restoreInProgress(),
        busyKinds: () => busyKinds(),
        alertType: () => get(alertStore).type,
        taskShown: () => taskShown(),
        bootNoticeShowing: () => noticeShowing(),
        realmLinkInUrl: () => new URLSearchParams(location.search).has('realm'),
        pick: (index, options) => changeCharOrAlert('boot.restoreLast', index, options),
        generation: () => changeCharGeneration(),
        supersede: () => supersedeChangeChar(),
        write: (chaId) => writeLastChaId(chaId),
        chatOpened: liveChatOpened,
        onUse: liveOnUse,
    }
}

/** The part of `RestoreDeps` that says whether the app is still idle on Home. */
export type HomeIdleDeps = Pick<RestoreDeps,
    'didFirstSetup' | 'botSettingAtStart' | 'botMakerMode' | 'selectedCharID' | 'settingsOpen' | 'studioOpen' | 'customGuiMenu'
    | 'playground' | 'utilityOpen' | 'realmStore' | 'charGrid' | 'library' | 'restoreInProgress' | 'busyKinds' | 'alertType'
    | 'taskShown' | 'bootNoticeShowing' | 'realmLinkInUrl'>

/** The production sources of `homeIdleAtLaunch`; read when used, like the restore's own. */
export function productionHomeIdleDeps(): HomeIdleDeps {
    return productionDeps()
}

/**
 * What the launch has already decided, as `startLaunchNavigation` passes it: `launchClaimed` is true when a
 * notification tap named a target that resolved and is being opened as the user's own pick, or a startup
 * resume that will open its own screen. It is a parameter and not a dependency so this module never imports
 * the launch, which imports it.
 */
export interface RestoreLaunch {
    launchClaimed: boolean
}

/**
 * True when nothing has taken the app off Home or is about to: no Home-level surface is open, no import or
 * restore runs and the first setup is done. Shared by the restore and the startup resume, so a surface added
 * to the list guards both.
 */
export function homeIdleAtLaunch(deps: HomeIdleDeps): boolean {
    return deps.didFirstSetup()
        && !deps.botSettingAtStart()
        && !get(deps.botMakerMode)
        && get(deps.selectedCharID) === -1
        && !get(deps.settingsOpen)
        && !get(deps.studioOpen)
        && !get(deps.customGuiMenu)
        && get(deps.playground) === 0
        && !deps.restoreInProgress()
        && !deps.busyKinds().some((kind) => kind === 'import' || kind === 'backupLoad')
        && !deps.taskShown()
        && (QUIET_ALERT_TYPES.has(deps.alertType()) || deps.bootNoticeShowing())
        && !deps.realmLinkInUrl()
        && !get(deps.utilityOpen)
        && !get(deps.realmStore)
        && !get(deps.charGrid)
        && !deps.library.isOpen()
}

/**
 * True when the restore may pick; evaluated once, synchronously, at the start. A claimed launch never holds:
 * the target's own pick is the restore, and a second pick would compete with it while an archived target
 * still waits at Home.
 */
function guardHolds(deps: RestoreDeps, launch?: RestoreLaunch): boolean {
    return !launch?.launchClaimed && homeIdleAtLaunch(deps)
}

/**
 * While the restore waits, supersedes it when a surface opens over Home. Only a restore that still holds
 * the latest generation is superseded, so a later user pick (which has bumped it) is never cancelled by a
 * surface that opens after. Returns the teardown for every subscription.
 */
function armWatchers(deps: RestoreDeps, ownGeneration: number): () => void {
    const stops: Array<() => void> = []
    const watch = <T>(source: Readable<T>, opensSurface: (value: T) => boolean): void => {
        let initial = true
        stops.push(source.subscribe((value) => {
            if (initial) {
                initial = false
                return
            }
            try {
                if (opensSurface(value) && deps.generation() === ownGeneration) {
                    deps.supersede()
                }
            } catch (error) {
                console.error(error)
            }
        }))
    }
    const stopAll = (): void => {
        for (const stop of stops.splice(0)) {
            try {
                stop()
            } catch (error) {
                console.error(error)
            }
        }
    }
    const isTrue = (value: boolean): boolean => value
    try {
        watch(deps.settingsOpen, isTrue)
        watch(deps.studioOpen, isTrue)
        watch(deps.customGuiMenu, isTrue)
        watch(deps.botMakerMode, isTrue)
        watch(deps.playground, (value) => value !== 0)
        watch(deps.utilityOpen, isTrue)
        watch(deps.realmStore, isTrue)
        watch(deps.charGrid, isTrue)
        watch(deps.library.watch(), isTrue)
    } catch (error) {
        stopAll()
        throw error
    }
    return stopAll
}

/** What the restore tells the recorder, and what the recorder tells it back. */
interface RecorderState {
    /** The chaId the restore picked, until a character or Home is selected or the pick ends. */
    pendingLaunch: string | null
    /** True once the recorder has seen a selection, after which the restore writes nothing back. */
    sawSelection: boolean
}

/**
 * Keeps the memory from now on. The store's current value (the boot's own Home) is skipped, unless a restore
 * pick has already selected, and the recorder is armed after the restore decision, so the boot never clears
 * the memory. Selecting another character forgets the id and writes it once the chat has opened: asked every
 * `OPEN_CHECK_MS` and on each use, or on use only for the character the restore picked. A selection of Home
 * forgets it; a hidden or trashed one counts as Home; a missing or malformed entry changes nothing.
 */
function armRecorder(deps: RestoreDeps, state: RecorderState): void {
    let initial = true
    let current: string | null = null
    let opening: string | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    let stopUse: (() => void) | null = null

    const stopCheck = (): void => {
        if (timer !== null) {
            clearInterval(timer)
            timer = null
        }
    }
    const endOpening = (): void => {
        opening = null
        stopCheck()
        const stop = stopUse
        stopUse = null
        stop?.()
    }
    const writeIfOpened = (): void => {
        try {
            if (opening === null) {
                return
            }
            const decision = recordDecision(deps.characterAt(get(deps.selectedCharID)))
            if (decision.kind !== 'record' || decision.chaId !== opening || !deps.chatOpened()) {
                return
            }
            const chaId = opening
            endOpening()
            deps.write(chaId)
        } catch (error) {
            console.error(error)
            stopCheck()
        }
    }
    const goHome = (): void => {
        state.sawSelection = true
        state.pendingLaunch = null
        current = null
        endOpening()
        deps.write(null)
    }

    deps.selectedCharID.subscribe((index) => {
        if (initial) {
            initial = false
            if (state.pendingLaunch === null || index < 0) {
                return
            }
        }
        // A throwing subscriber would stop the store's later notifications.
        try {
            if (index < 0) {
                goHome()
                return
            }
            const decision = recordDecision(deps.characterAt(index))
            if (decision.kind === 'home') {
                goHome()
            } else if (decision.kind === 'record' && decision.chaId !== current) {
                state.sawSelection = true
                const byLaunch = state.pendingLaunch === decision.chaId
                state.pendingLaunch = null
                endOpening()
                current = decision.chaId
                writeSafely(deps, null)
                opening = decision.chaId
                stopUse = deps.onUse(writeIfOpened)
                if (!byLaunch) {
                    timer = setInterval(writeIfOpened, OPEN_CHECK_MS)
                }
            }
        } catch (error) {
            console.error(error)
        }
    })
}

function writeSafely(deps: RestoreDeps, chaId: string | null): void {
    try {
        deps.write(chaId)
    } catch (error) {
        console.error(error)
    }
}

function endOf(outcome: ChangeCharOutcome | 'error'): RestoreEnd {
    if (outcome === 'selected' || outcome === 'superseded' || outcome === 'gone' || outcome === 'error') {
        return outcome
    }
    return 'failed'
}

/**
 * Starts the restore and the recorder. Synchronous up to the pick; the returned promise ends when the
 * restore does and is for tests, the boot discards it. Never throws and never rejects. A claimed launch
 * skips the restore but still arms the recorder, so the target the tap opens is the one remembered.
 */
export function startLastCharacterRestore(deps?: RestoreDeps, launch?: RestoreLaunch): Promise<RestoreEnd> {
    let live: RestoreDeps
    try {
        live = deps ?? productionDeps()
        // A read-only page writes nothing this load, so it neither restores nor remembers.
        if (live.readOnlyPage()) {
            return Promise.resolve('read-only')
        }
    } catch (error) {
        console.error(error)
        return Promise.resolve('error')
    }

    let end: Promise<RestoreEnd> = Promise.resolve('skipped')
    let stopWatchers: () => void = () => { }
    const recorder: RecorderState = { pendingLaunch: null, sawSelection: false }
    try {
        const chaId = live.storedChaId()
        const index = chaId ? resolveRestoreIndex(live.characters(), chaId) : null
        if (chaId && index !== null && guardHolds(live, launch)) {
            // A page death during the open must find no id, so it is forgotten before the pick.
            writeSafely(live, null)
            recorder.pendingLaunch = chaId
            const putBack = (): void => {
                recorder.pendingLaunch = null
                if (!recorder.sawSelection) {
                    writeSafely(live, chaId)
                }
            }
            let pending: Promise<ChangeCharOutcome | 'error'>
            try {
                pending = live.pick(index, { keepInteraction: true, quiet: true })
            } catch (error) {
                putBack()
                throw error
            }
            // The pick has already counted itself, so this is the generation it must still hold to select.
            const ownGeneration = live.generation()
            end = pending.then(endOf, (): RestoreEnd => 'error').then((result) => {
                if (result !== 'selected') {
                    putBack()
                }
                return result
            })
            stopWatchers = armWatchers(live, ownGeneration)
        }
    } catch (error) {
        console.error(error)
        end = Promise.resolve('error')
    }
    try {
        armRecorder(live, recorder)
    } catch (error) {
        console.error(error)
    }
    return end.finally(stopWatchers)
}
