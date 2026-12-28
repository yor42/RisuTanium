import {
    nativeSyncState, onNativeSyncState, registerPageInstance, schedIncarnation, setSchedProbeEventSink, type NativeSyncAnswer,
} from 'src/ts/android/schedHost'
import { pushOnHere } from 'src/ts/push/pushMark'
import { createNativeClaimPort } from './nativeClaimPort'
import { createStateFileClaimPort, resolveByYouInStateFile, snapshotInStateFile, type ScheduleClaimPort } from './scheduleClaimPort'
import { nodeRunnerGateOpen } from './nodeRunnerGate'
import { readNodeRunnerNote } from './nodeRunnerNote'
import {
    abortScheduledRuns, isInFlight, pageScheduleOwner, setStrandedClaimConverter, setStrandedClaimListener, ticketKey, type ScheduleClaimTicket,
} from './scheduleClaimRegistry'
import { markIntakeAbsent, markIntakePending, markIntakeUndecided, registerIntake, runIntake, startHostLifecycle } from './scheduleHostLifecycle'
import type { ScheduleOwner } from './scheduleLedger'
import { runIdsOf } from './scheduleList'
import { createStateFileReportStore, drainStoredReports } from './scheduleReportStore'
import { emitScheduleRunEvent, requestReportDrain, setReportDrain, showReport, type ScheduleRunnerStatus } from './scheduleRunEvents'
import { currentRunnerStatus, resetRunnerStatusForTests, setRunnerStatus } from './scheduleRunnerStatus'
import type { PauseRunnerSeams, ScheduledRunner, ScheduledRunSeams } from './scheduledRun'

/**
 * The page's scheduled-run start. It reads the state file, never creates it, and loads the runner only when the device switch
 * is on, so a page with no schedules never imports the runner or the Utility conversation engine. Called once per page life
 * from `bootstrap.ts` on a writable page, never awaited.
 *
 * Order on the state-file path (Tauri store; Android with a dormant or unavailable host): the page's owner; the claim port; the
 * stranded-claim listener (a conversion of a stranded claim is durable and asks for a report drain); the boot pass that turns this
 * page's earlier claims into `failed: interrupted`; the report drain; then the switch read. A boot pass the state file refused
 * for a seal or a failure is repeated by the runner before its first claim.
 *
 * Reports are pulled, not pushed: the drain lists the stored `failed`, `skipped` and `missed` outcomes of the current run items
 * that no listener has been shown, shows them and marks them. It is registered before the runner starts and runs only when a
 * request is pending (a listener attached, an outcome written), so a slow runner start never holds a report back.
 *
 * Android first asks the host (`nativeSyncState`). `open`: the host owns the claims, so the page registers as an instance of the
 * host, uses the native port and starts the lifecycle hub; the boot sync and the intake's first pass settle, whatever they
 * answer, before the runner's first start. `dormant` and `unavailable`: the path above, with no other call to the host.
 * `unknown`: no port and no runner; a later re-probe that reaches a final answer continues the boot on its path.
 *
 * On the native path the drain also asks the intake for a `report` pass, since a runner outcome of the host reaches the page only
 * through the intake; the state-file part of the drain covers the ledger the page wrote before the host took over.
 *
 * The desktop app (the Tauri store off Android) takes the state-file path with tool seams: its runner builds the tool loop of a
 * tool item through `unattendedRun`, reports on the page through `scheduleToolReport`, applies a reply's suggestion cards through `runCardApply` and holds
 * paused calls through `desktopPauses`. Android gets none of them, whatever its host answers.
 *
 * A Node page takes the viewer boot (`bootNodeViewer`) instead: it never loads the runner or a claim port. That boot also
 * takes a press on a push notice (a worker's message, or the address it opened) and, with push on, checks this device; it
 * registers no worker. The one exception is the
 * runner page (`#risu-runner`, `bootNodeRunner`): it reads the server's binding and, only when its own key is the bound runner,
 * takes a state-file claim port and starts the runner, which builds the tool loop of a tool item through `unattendedRun`.
 *
 * `runnerStatus()` is `waiting-for-host` until the boot ends or the probe answers; `no-host` without the Tauri store; `running`
 * once the boot ended with a port (a runner start that rejects afterwards leaves it, and is retried by the next start);
 * `gave-up` when the probe gave up, the host refused the page, or the boot rejected before it ended. Each change is an event.
 */

let started: Promise<ScheduledRunner | null> | null = null
let port: ScheduleClaimPort | null = null
let portKind: 'native' | 'state-file' | null = null
let bootReady = false
let continued = false
let nativeSyncStart: (trigger: 'boot') => Promise<void> = async () => { }
let stopViewer: (() => void) | null = null
/** The attended Node page's intake triggers (its own visibility listener). */
let stopNodeTriggers: Array<() => void> = []
/** The Node runner page's timers and its runner, ended together by stopNodeRunner. */
let stopRunnerWork: Array<() => void> = []
let runnerStopped = false
/** Set once the runner page's own boot start finished without error; the heartbeat then starts a runner that booted switched off. */
let switchWatch = false
/** The seams of the Node runner page (delivery, visibility, notices) or of the desktop app (tools and their report); null elsewhere. */
let runnerSeams: Partial<ScheduledRunSeams> | null = null
/** The desktop app's `pagePause`, built when the runner starts, so its modules load with the runner; null elsewhere. */
let pagePauseOf: (() => Promise<PauseRunnerSeams>) | null = null

/** What the runner is doing now; see the header for the values. The state itself lives in `scheduleRunnerStatus`. */
export function runnerStatus(): ScheduleRunnerStatus {
    return currentRunnerStatus()
}

function setStatus(next: ScheduleRunnerStatus): void {
    setRunnerStatus(next)
}

/** A boot that rejects before it ended is a boot that gave up; the error is the caller's to log or rethrow. */
function bootFailed(): void {
    if (!bootReady) {
        setStatus('gave-up')
    }
}

/** The boot reached its end with a port: the status, then the drain, both before the runner's first start. */
function finishBoot(drain: (ids: readonly string[] | null) => Promise<void>): void {
    bootReady = true
    setStatus('running')
    setReportDrain(drain)
}

/** Registers the boot-time native sync (the content reconcile); the default is a resolved no-op. */
export function registerNativeSync(start: ((trigger: 'boot') => Promise<void>) | null): void {
    nativeSyncStart = start ?? (async () => { })
}

/** The claim port the page runs on this page life, or null before the boot chose one (or while the host's answer is unknown). */
export function activeClaimPort(): { kind: 'native' | 'state-file', port: ScheduleClaimPort } | null {
    return port === null || portKind === null ? null : { kind: portKind, port }
}

/**
 * The two port operations Run now needs: the host's own port when one is active, else, on a Node viewer page with the gate open,
 * the state file's snapshot and by-you record through the Node backend. Null on every other page (Tauri and Android keep the
 * active port exactly; the runner page never opens the attended gate).
 */
export function runNowPort(): Pick<ScheduleClaimPort, 'snapshot' | 'resolveByYou'> | null {
    const active = activeClaimPort()
    if (active !== null) {
        return active.port
    }
    return nodeRunnerGateOpen() ? { snapshot: snapshotInStateFile, resolveByYou: (args) => resolveByYouInStateFile(args, Date.now) } : null
}

async function resolveAbandoned(claimPort: ScheduleClaimPort): Promise<void> {
    // The conversions are durable; the drain finds them in the store, so nothing is delivered from here.
    await claimPort.resolveAbandonedClaims()
}

/** The state file's report drain: the stored outcomes of the requested run items (all of them for `null`) that still exist. */
function stateFileDrain(): (ids: readonly string[] | null) => Promise<void> {
    const store = createStateFileReportStore()
    return async (ids) => {
        // Loaded when a drain runs, so a page with no schedules and no listener never pulls the database store into the boot.
        const { DBState } = await import('../../../stores.svelte')
        const current = runIdsOf(DBState.db)
        const wanted = ids === null ? [...current] : ids.filter((id) => current.has(id))
        await drainStoredReports(store, wanted, (report) => showReport(report))
    }
}

/** The native path's drain: the state-file part over the ledger from before the flip, and a report pass of the intake for the host's rows. */
function nativeDrain(): (ids: readonly string[] | null) => Promise<void> {
    const stateFile = stateFileDrain()
    return async (ids) => {
        void runIntake('report')
        await stateFile(ids)
    }
}

/** With the switch on, starts the runner (or, when one already runs, asks it for a pass now); false when the switch is off or the boot has not finished. */
export async function startScheduledRunsIfOn(): Promise<boolean> {
    if (port === null || !bootReady) {
        return false
    }
    const snapshot = await port.snapshot([])
    if (!snapshot.ok || !snapshot.switchOn) {
        return false
    }
    if (started !== null) {
        // A runner already started this page life only needs a pass now, since the switch may have been off for a while.
        const running = await started
        void running?.trigger()
        return running !== null
    }
    const attempt = (async (): Promise<ScheduledRunner | null> => {
        const { createPageScheduledRunner } = await import('./scheduledRun')
        const pagePause = pagePauseOf === null ? undefined : await pagePauseOf()
        const runner = createPageScheduledRunner(port as ScheduleClaimPort, { ...runnerSeams, ...(pagePause === undefined ? {} : { pagePause }) })
        await runner.start()
        return runner
    })()
    started = attempt
    try {
        return (await attempt) !== null
    } catch (error) {
        // A rejected start is not a runner: the next ask creates and starts one again.
        if (started === attempt) {
            started = null
        }
        throw error
    }
}

function listenForStranded(): void {
    setStrandedClaimListener(() => {
        void requestReportDrain(null)
    })
}

async function bootStateFile(owner: ScheduleOwner): Promise<void> {
    port = createStateFileClaimPort({ now: Date.now, owner })
    portKind = 'state-file'
    listenForStranded()
    await resolveAbandoned(port)
    finishBoot(stateFileDrain())
    await startScheduledRunsIfOn()
}

async function bootNative(owner: ScheduleOwner): Promise<void> {
    const incarnation = await schedIncarnation()
    if (incarnation === null) {
        setStatus('gave-up')
        return
    }
    const nativeOwner: ScheduleOwner = { host: 'page', incarnation, instance: owner.instance }
    if (!await registerPageInstance(nativeOwner.instance)) {
        setStatus('gave-up')
        return
    }
    const native = createNativeClaimPort({ owner: nativeOwner })
    port = native
    portKind = 'native'
    setStrandedClaimConverter((ticket) => native.convertStranded(ticket))
    listenForStranded()
    await resolveAbandoned(native)
    startHostLifecycle()
    // Intake registration is awaited here, before the boot sync and the intake's first pass; a rejected load fails the boot closed.
    registerIntake((await import('./scheduleIntake')).startScheduleIntake)
    // The watcher only shows a live run and asks for a pass when one ends; it is a view aid, so a failed load never stops the boot.
    try {
        (await import('./scheduleNativeRunWatch.svelte')).startNativeRunWatch()
    } catch (error) {
        console.error('Schedules: The native run watcher did not start:', error)
    }
    await (await import('./scheduleNativeSync')).startNativeSync()
    await nativeSyncStart('boot')
    await runIntake('boot')
    finishBoot(nativeDrain())
    await startScheduledRunsIfOn()
}

/**
 * A press on a notice reaches an open page as the worker's message. Any tab of the app can be the one the worker chooses, also
 * one opened before push was turned on, so this does not depend on the mark. It registers nothing.
 */
function listenForNoticePresses(): void {
    const container = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker
    if (typeof container?.addEventListener !== 'function') {
        return
    }
    const onMessage = (event: MessageEvent): void => {
        const data: unknown = event.data
        if (typeof data !== 'object' || data === null || !('type' in data) || data.type !== 'risu-push-open'
            || !('open' in data) || typeof data.open !== 'string') {
            return
        }
        const { open } = data
        void import('src/ts/push/pushNotices')
            .then((notices) => notices.openTarget(open))
            .catch((error: unknown) => { console.error(error) })
    }
    container.addEventListener('message', onMessage)
    // Messages to a page wait until it takes them, which adding a listener alone does not always do.
    container.startMessages?.()
    stopNodeTriggers.push(() => container.removeEventListener('message', onMessage))
}

/**
 * A Node page is a viewer: the server owns the state and nothing runs on the page, so there is no claim port, no boot pass over
 * claims and no runner. The drain shows the stored outcomes and the server's notices, and the poll asks for it when the doc
 * moved. A server without the schedule state leaves the page as it was.
 */
async function bootNodeViewer(): Promise<void> {
    setStatus('no-host')
    listenForNoticePresses()
    markIntakePending()
    const { openNodeBackend } = await import('./scheduleStateNode')
    if (await openNodeBackend('run') === 'unsupported') {
        markIntakeAbsent()
        return
    }
    // Primes the server's zone for the page's validation and lines; one status read per page load, its failure is the note's `unknown`.
    if (nodeRunnerGateOpen()) {
        void readNodeRunnerNote()
    }
    const reports = stateFileDrain()
    const viewer = await import('./scheduleNoticeViewer')
    setReportDrain(async (ids) => {
        await reports(ids)
        await viewer.drainNotices()
    })
    // A server whose capabilities report the outbox gets the intake and the dropped drain; the runner page registers neither.
    const transport = await import('./nodeRunnerTransport')
    let onRevision: (() => void) | undefined
    const caps = await transport.outboxCapable()
    if (caps === 'capable') {
        const [{ startNodeScheduleIntake }, { drainDroppedOutbox }] = await Promise.all([import('./nodeIntakeHost'), import('./nodeOutboxDrain')])
        registerIntake(startNodeScheduleIntake)
        const pass = (trigger: 'boot' | 'visible' | 'report'): void => {
            void runIntake(trigger)
            void drainDroppedOutbox()
        }
        // Its own listener: the lifecycle hub's visibility hook returns unless the Android probe is open.
        const onVisibility = (): void => {
            if (document.visibilityState === 'visible') {
                pass('visible')
            }
        }
        document.addEventListener('visibilitychange', onVisibility)
        stopNodeTriggers.push(() => document.removeEventListener('visibilitychange', onVisibility))
        onRevision = () => pass('report')
        pass('boot')
    } else if (caps === 'not-capable') {
        markIntakeAbsent()
    } else {
        // A failed read says nothing about the server: the export asks for itself rather than reading "no outbox".
        markIntakeUndecided()
    }
    stopViewer = viewer.startNoticeViewer({ ...(onRevision === undefined ? {} : { onRevision }) })
    // Loaded only for a server that holds waiting calls; a load that fails leaves the rest of the boot as it is.
    if (await transport.schedulePauseCapable()) {
        try {
            const { startPauseWatch } = await import('./pauseWatch')
            stopNodeTriggers.push(startPauseWatch())
        } catch (error) {
            console.error('Schedules: The watcher of waiting questions did not start:', error)
        }
    }
    if (pushOnHere()) {
        void import('src/ts/push/pushClient')
            .then((push) => push.checkPush())
            .catch((error: unknown) => { console.error(error) })
    }
    // Read after the watcher runs, which is what opens a question's window.
    if (location.hash.startsWith('#risu-notice=')) {
        void import('src/ts/push/pushNotices')
            .then((notices) => notices.openNoticeLink())
            .catch((error: unknown) => { console.error(error) })
    }
}

const RUNNER_HEARTBEAT_MS = 30_000
/** The longest one folder or capabilities request of the runner page may take (MC-16418). */
const RUNNER_REQUEST_LIMIT_MS = 30_000
/** How long after the runner page's boot a provider no plugin has registered yet is still waited for. */
const PROVIDER_REGISTRATION_MS = 2 * 60_000

function randomHex(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function runnerZone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    } catch {
        return 'UTC'
    }
}

/** The runner page's claim port, remembering each ticket it granted so the page knows whether a run is held. */
function trackTickets(inner: ScheduleClaimPort, tickets: Map<string, ScheduleClaimTicket>): ScheduleClaimPort {
    return {
        ...inner,
        async claim(args) {
            const result = await inner.claim(args)
            if (result.ok) {
                tickets.set(ticketKey(result.ticket), result.ticket)
            }
            return result
        },
    }
}

/** Ends the runner page's timers and its runner. Safe to call twice. */
async function stopNodeRunner(): Promise<void> {
    runnerStopped = true
    switchWatch = false
    const work = stopRunnerWork
    stopRunnerWork = []
    for (const stop of work) {
        stop()
    }
    const running = started === null ? null : await started.catch(() => null)
    running?.stop()
}

/**
 * The Node runner page's boot. Nothing runs when the page is already blocked. A server without the schedule state, or one that
 * cannot be read, blocks the page (the retry reload asks again); a key that is not the bound runner is `unpaired` and does nothing
 * more. The bound runner takes the owner ``{ host: 'node-runner' }`` and the state-file claim port, repeats the abandoned-claim
 * pass, then starts the runner, unless the boot watchdog already blocked this page life. The runner registers no intake, drain or
 * poller: it never shows a reply.
 *
 * Before a run it reads the replies of the conversation that wait on the server, against a tree proven current.
 *
 * While running it keeps a heartbeat every 30 s (a 403 ``replaced`` stops the runner and leaves the page ``unpaired``), polls the
 * doc every 2 s while a ticket is held, and maps the page's save loop to the runner state.
 *
 * It is the only page whose folder and capabilities requests have a time limit: a request that never answers would keep its run
 * from ending, and with it every other schedule.
 */
async function bootNodeRunner(): Promise<void> {
    const bootedAt = Date.now()
    setStatus('no-host')
    const page = await import('./runnerPage')
    if (page.runnerState() === 'blocked') {
        return
    }
    const block = (reason: string): void => {
        page.setRunnerState('blocked', reason)
        page.requestRunnerReload('retry')
    }
    const node = await import('./scheduleStateNode')
    const open = await node.openNodeBackend('run')
    if (open !== 'open') {
        block(open === 'unsupported' ? 'no-schedule-state' : 'schedule-caps')
        return
    }
    const transport = await import('./nodeRunnerTransport')
    let binding: Awaited<ReturnType<typeof transport.runnerGet>> = null
    try {
        binding = await transport.runnerGet()
    } catch {
        binding = null
    }
    if (page.runnerState() === 'blocked') {
        return
    }
    if (binding === null) {
        block('runner-read')
        return
    }
    if (!binding.isMe) {
        page.setRunnerState('unpaired')
        return
    }
    runnerStopped = false
    const caps = await import('src/ts/storage/nodeStorage')
    caps.setNodeCapsLimit(RUNNER_REQUEST_LIMIT_MS)
    ;(await import('../../mcp/folder/folderBackendNode')).setNodeFolderRequestLimit(RUNNER_REQUEST_LIMIT_MS)
    const owner: ScheduleOwner = { host: 'node-runner', incarnation: randomHex(), instance: randomHex() }
    const tickets = new Map<string, ScheduleClaimTicket>()
    const held = (): ScheduleClaimTicket[] => {
        for (const [key] of tickets) {
            if (!isInFlight(key)) {
                tickets.delete(key)
            }
        }
        return [...tickets.values()]
    }
    page.setRunnerTicketProbe(() => held().length > 0)
    const claimPort = trackTickets(createStateFileClaimPort({ now: Date.now, owner }), tickets)
    port = claimPort
    portKind = 'state-file'
    listenForStranded()
    await resolveAbandoned(claimPort)
    bootReady = true
    setStatus('running')
    if (!page.noteRunnerBootComplete()) {
        return
    }
    const poll = await import('./nodeRunnerPoll')
    stopRunnerWork.push(poll.startRunnerPoll({
        held,
        read: node.readNodeStateDoc,
        abort: abortScheduledRuns,
        onReleased: page.runnerTicketReleased,
    }))
    const loop = await import('src/ts/storage/store2/saveLoop')
    stopRunnerWork.push(poll.startSaveObserver({
        isParked: loop.isSaveLoopParked,
        isTreeReplaced: loop.isSaveLoopTreeReplaced,
        isStopped: loop.isSaveLoopStopped,
        setState: page.setRunnerState,
        requestReload: page.requestRunnerReload,
    }))
    const stamps = await import('src/ts/storage/store2/baselineStamp')
    const state = await import('./scheduleState')
    const { createNodePauseSeams } = await import('./nodePauses')
    const { createWaitingReplies } = await import('./waitingReplies')
    const { getSavedConversation } = await import('../conversations/conversationStore')
    const { DBState } = await import('../../../stores.svelte')
    const plugins = await import('../../../plugins/apiV3/runnerPluginConsent.svelte')
    runnerSeams = {
        isVisible: () => true,
        notify: await state.createNodeNoticeNotifier(),
        // The runner shows no outcome: viewers read the ledger and the server's notices.
        outcomes: async () => { },
        // Loaded when a tool run starts, so a runner with no tool item never pulls the tool modules into its boot.
        loopFor: async (run) => {
            // Here and nowhere later in the run, so that every reader of the run sees one answer.
            caps.forgetUnusableNodeCaps()
            return (await import('./unattendedRun')).unattendedLoopFor(run)
        },
        nodeRunner: {
            append: async (headerLine, body64) => {
                const answer = await transport.outboxAppend(headerLine, body64)
                const body = answer.body
                const code = typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'string' ? body.code : null
                return { status: answer.status, code }
            },
            outboxFull: async () => {
                try {
                    return (await transport.runnerGet())?.outboxFull ?? null
                } catch {
                    return null
                }
            },
            restoreGen: async () => {
                const read = await node.readNodeStateDoc()
                if (read.kind !== 'doc') {
                    return null
                }
                const gen = read.doc.restoreGen
                return typeof gen === 'number' && Number.isSafeInteger(gen) && gen >= 0 ? gen : 0
            },
            baselineStamp: stamps.bootBaselineStamp,
            // Null on a server that holds no waiting calls, and such a run then behaves as `deny`.
            pauses: () => createNodePauseSeams(tickets),
            waitingReplies: createWaitingReplies({
                list: (cursor) => transport.outboxList({ ...(cursor === undefined ? {} : { cursor }), limit: 64, cls: 'deliver' }),
                body: transport.outboxBody,
                stamp: stamps.bootBaselineStamp,
                runIds: () => runIdsOf(DBState.db),
                saved: getSavedConversation,
                currentTree: (judge) => loop.withCurrentTree(judge),
                sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
                now: Date.now,
            }),
            plugins: async (modelId) => {
                // A plugin model that cannot be judged waits; any other model is not held back by a failure here.
                const unknown = modelId === null ? 'go' : 'later'
                try {
                    const changed = await plugins.runnerPluginsChanged()
                    if (changed === true) {
                        // Every model waits: a plugin removed from the list may also edit requests.
                        if (!runnerStopped && page.runnerState() !== 'blocked') {
                            page.requestRunnerReload('idle')
                        }
                        return 'later'
                    }
                    if (changed === null) {
                        return unknown
                    }
                    if (modelId === null) {
                        return 'go'
                    }
                    const owner = (await import('../../../plugins/apiV3/v3.svelte')).pluginOfModel(modelId)
                    if (owner === null) {
                        // A plugin registers its provider some time after the plugins were loaded.
                        return Date.now() - bootedAt < PROVIDER_REGISTRATION_MS ? 'later' : 'refused'
                    }
                    const { sha256Hex } = await import('src/ts/assetHash')
                    const hash = await sha256Hex(new TextEncoder().encode(owner.script))
                    return plugins.runnerPluginHas(hash, 'provider') ? 'go' : 'refused'
                } catch (error) {
                    console.error('Schedules: The plugin of a scheduled run could not be checked:', error)
                    return unknown
                }
            },
        },
    }
    const zone = runnerZone()
    // The loaded plugin permissions are fixed for this page life, so a changed file asks for the page's reload.
    const watchPlugins = async (): Promise<void> => {
        if (await plugins.runnerPluginsChanged() === true && !runnerStopped && page.runnerState() !== 'blocked') {
            page.requestRunnerReload('idle')
        }
    }
    const beat = async (): Promise<void> => {
        if (await transport.runnerHeartbeat(zone) === 'replaced') {
            if (!runnerStopped) {
                await stopNodeRunner()
                page.setRunnerState('unpaired', 'replaced')
            }
            return
        }
        void watchPlugins()
        // A runner booted with the switch off starts on the first heartbeat after the switch turns on, and only once the boot's
        // own start finished. Never after `stopNodeRunner`, and never on a page the save observer blocked (it blocks without
        // stopping the runner). All of it is read after the heartbeat's await.
        if (!switchWatch || started !== null || runnerStopped || page.runnerState() === 'blocked') {
            return
        }
        try {
            await startScheduledRunsIfOn()
            if (runnerStopped) {
                await stopNodeRunner()
            }
        } catch (error) {
            console.error('Schedules: The runner did not start:', error)
            await stopNodeRunner()
            block('runner-start')
        }
    }
    void beat()
    const beatTimer = setInterval(() => { void beat() }, RUNNER_HEARTBEAT_MS)
    stopRunnerWork.push(() => clearInterval(beatTimer))
    try {
        await startScheduledRunsIfOn()
        if (runnerStopped) {
            await stopNodeRunner()
        } else {
            switchWatch = true
        }
    } catch (error) {
        console.error('Schedules: The runner did not start:', error)
        await stopNodeRunner()
        block('runner-start')
    }
}

/**
 * The waiting questions of the desktop app show whether or not the schedule switch is on, and so does the notice for the ones
 * a restore dropped. The watcher and its modules load only once there is a waiting call: one in the file at boot, or the first
 * one written later. A load that fails leaves the runner as it is.
 */
async function startDesktopPauseWatch(): Promise<void> {
    try {
        const { decodeToolPauses, openToolPausesStore, setToolPausesListener, TOOL_PAUSES_KEY } = await import('./toolPausesFile')
        // Listening before the read, so a call written meanwhile is not missed. The watcher then puts its own listener in place.
        let loading = false
        const load = (): void => {
            if (!loading) {
                loading = true
                void loadDesktopPauseWatch()
            }
        }
        setToolPausesListener(load)
        stopNodeTriggers.push(() => setToolPausesListener(null))
        const held = decodeToolPauses((await (await openToolPausesStore()).read(TOOL_PAUSES_KEY)).bytes)
        if (held.kind === 'loaded' && Object.keys(held.doc.items).length > 0) {
            load()
        }
    } catch (error) {
        console.error('Schedules: The waiting questions could not be looked up:', error)
    }
}

async function loadDesktopPauseWatch(): Promise<void> {
    try {
        const [{ startPauseWatch }, { createDesktopPauseWatch, noticeDroppedPauses }] = await Promise.all([import('./pauseWatch'), import('./desktopPauses')])
        stopNodeTriggers.push(startPauseWatch(createDesktopPauseWatch({
            trigger: () => {
                void startScheduledRunsIfOn().catch((error: unknown) => {
                    console.error('Schedules: The runner did not start:', error)
                })
            },
        })))
        void noticeDroppedPauses()
    } catch (error) {
        console.error('Schedules: The watcher of waiting questions did not start:', error)
    }
}

async function continueBoot(state: NativeSyncAnswer, owner: ScheduleOwner): Promise<void> {
    if (state === 'open') {
        await bootNative(owner)
    } else if (state === 'dormant' || state === 'unavailable') {
        await bootStateFile(owner)
    }
}

export async function scheduledRunsAtBoot(): Promise<void> {
    try {
        await bootPage()
    } catch (error) {
        bootFailed()
        throw error
    }
}

async function bootPage(): Promise<void> {
    const { getAppStoreKind } = await import('src/ts/storage/store/appStore')
    const kind = await getAppStoreKind()
    if (kind === 'node') {
        if ((await import('./runnerPage')).isRunnerPage()) {
            await bootNodeRunner()
        } else {
            await bootNodeViewer()
        }
        return
    }
    if (kind !== 'tauri') {
        setStatus('no-host')
        return
    }
    const owner = await pageScheduleOwner()
    const { transportKind } = await import('src/ts/storage/tauriByteTransport')
    if (transportKind() !== 'android') {
        // Set before the boot, which starts the runner. Both load when a tool run needs them.
        runnerSeams = {
            loopFor: async (run) => {
                const [{ unattendedLoopFor }, { openRunFolders }] = await Promise.all([import('./unattendedRun'), import('./runFolderGrants')])
                return unattendedLoopFor(run, openRunFolders)
            },
            pageReport: async (report) => {
                // Not awaited: the run's slot settles while its cards are applied.
                void import('./runCardApply').then((cards) => cards.applyRunCards(report)).catch((error: unknown) => {
                    console.error('Schedules: The suggestions of a run could not be applied:', error)
                })
                await (await import('./scheduleToolReport')).reportPageRun(report)
            },
        }
        pagePauseOf = async () => (await import('./desktopPauses')).createDesktopPagePause(owner)
        // Before the boot, whose first pass may run a due slot for a long time: a question of an earlier session shows meanwhile.
        // An answer given before the runner is ready is stored, and the pass that starts it reads it.
        await startDesktopPauseWatch()
        await bootStateFile(owner)
        return
    }
    setSchedProbeEventSink((event) => {
        if (event.kind === 'probe-gave-up') {
            setStatus('gave-up')
        }
        emitScheduleRunEvent(event)
    })
    const state = await nativeSyncState()
    if (state === 'unknown') {
        // No port and no runner until the host gives a final answer; a re-probe that does continues here once.
        const stop = onNativeSyncState((final) => {
            stop()
            if (!continued) {
                continued = true
                void continueBoot(final, owner).catch((error: unknown) => {
                    bootFailed()
                    console.error(error)
                })
            }
        })
        return
    }
    continued = true
    await continueBoot(state, owner)
}

/** Forgets the page's port and runner between tests. */
export function resetScheduledRunBootForTests(): void {
    stopViewer?.()
    stopViewer = null
    for (const stop of stopNodeTriggers) {
        stop()
    }
    stopNodeTriggers = []
    for (const stop of stopRunnerWork) {
        stop()
    }
    stopRunnerWork = []
    runnerStopped = false
    switchWatch = false
    runnerSeams = null
    pagePauseOf = null
    started = null
    port = null
    portKind = null
    bootReady = false
    continued = false
    resetRunnerStatusForTests()
    nativeSyncStart = async () => { }
}
