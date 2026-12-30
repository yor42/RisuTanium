<script lang="ts">
    import { onMount, untrack } from 'svelte'
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import {
        deleteRun, listRuns, setRunPaused, setScheduleSwitch, stopRun,
        type RunDone, type RunFields, type RunGroup, type RunListEntry, type RunListing,
    } from 'src/ts/process/utility/schedules/runCommands'
    import { askAboutBattery } from 'src/ts/process/utility/schedules/batteryNotice'
    import { failureText, formatRunTime, groupTitle, lastReasonText, nextLine, nodeRunnerLines, pauseStateText, repeatSummary, runnerStatusText } from 'src/ts/process/utility/schedules/runCopy'
    import { answerPausedQuestion, pausedQuestions, requestPauseRead } from 'src/ts/process/utility/schedules/pausedQuestions.svelte'
    import { lastNodeRunnerNote, lastNodeRunnerZone, readNodeRunnerNote, type NodeRunnerNote } from 'src/ts/process/utility/schedules/nodeRunnerNote'
    import { runnerUnpair } from 'src/ts/process/utility/schedules/nodeRunnerTransport'
    import { onNodeStateRevision } from 'src/ts/process/utility/schedules/nodeStateRevision'
    import { localZone, onRescanRequest } from 'src/ts/process/utility/schedules/remindRuntime'
    import { lastRunLine, runNowAction } from 'src/ts/process/utility/schedules/runNowAction'
    import type { WallRepeat } from 'src/ts/process/utility/schedules/scheduleDue'
    import { capsOf } from 'src/ts/process/utility/schedules/scheduleLedger'
    import type { ScheduleView } from 'src/ts/process/utility/schedules/scheduleList'
    import type { ScheduleArmAuth } from 'src/ts/process/utility/schedules/scheduleState'
    import { runNowEligibility } from 'src/ts/process/utility/schedules/scheduleRunNow'
    import { currentRunnerStatus, onRunnerStatus } from 'src/ts/process/utility/schedules/scheduleRunnerStatus'
    import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
    import { isAndroidTransport } from 'src/ts/storage/tauriByteTransport'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from 'src/lib/UI/GUI/Button.svelte'
    import CheckInput from 'src/lib/UI/GUI/CheckInput.svelte'
    import ScheduleRunCard from 'src/lib/Utility/ScheduleRunCard.svelte'
    import WeekStrip from 'src/lib/Utility/WeekStrip.svelte'
    import PushDevices from './PushDevices.svelte'
    import ScheduledRunLimits from './ScheduledRunLimits.svelte'
    import ScheduledRunPlugins from './ScheduledRunPlugins.svelte'

    /** The list is derived again at least this often, so a slot that passes while the page is open changes its row. */
    const TICK_MS = 30 * 1000
    const GROUP_ORDER: readonly RunGroup[] = ['active', 'paused', 'needs-confirmation', 'newer']
    const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
    const WEEKDAYS = [1, 2, 3, 4, 5]

    let listing = $state<RunListing | null>(null)
    let editing = $state<{ view: ScheduleView, fields: RunFields, auth: ScheduleArmAuth } | null>(null)
    let actionError = $state('')
    let actionNote = $state('')
    // The run a Run now is in flight for. The command resolves only when the whole reply ends, so it does not hold the section-wide `busy`.
    let runNowId = $state<string | null>(null)
    let busy = $state(false)
    // The box shows the stored switch, except while the person's own ON confirm is open: a refresh then must not flip it.
    let switchShown = $state(false)
    let confirming = false
    let runner = $state(currentRunnerStatus())
    // What the server's runner status said at the last refresh; set together with the listing, so it is never ahead of it.
    let note = $state<NodeRunnerNote | null>(null)
    // The runner's zone the list's times were derived in, set with the listing; null off Node pages and while it is not known.
    let nodeZone = $state<string | null>(null)
    // The runs a Stop was sent for, by id, with the claimed slot it named; an id leaves once a refresh shows another entry.
    let stopping = $state<Record<string, string>>({})
    // The continuing questions a Stop was sent for, by key, with their question number; the button is off until that changes.
    let stoppedQuestions = $state<Record<string, number>>({})

    // A refresh that finishes after a newer one started is dropped, so a slow read never shows an older list.
    let refreshes = 0
    async function refresh(): Promise<void> {
        const mine = ++refreshes
        try {
            // The note is read first: on a Node page it refreshes the runner zone the list's next lines are derived in.
            const answered = await readNodeRunnerNote()
            const next = await listRuns()
            if (mine !== refreshes) {
                return
            }
            // A failed read never replaces what an earlier read answered.
            note = answered.kind === 'unknown' ? lastNodeRunnerNote() ?? answered : answered
            nodeZone = answered.kind === 'not-node' ? null : lastNodeRunnerZone()
            listing = next
            pruneStopping(next)
            if (!busy && !confirming) {
                switchShown = next.state.ok === true && next.state.switchOn
            }
        } catch (error) {
            console.error('Scheduled runs: The list could not be read:', error)
        }
    }

    function claimMark(entry: RunListEntry): string | null {
        return entry.last !== null && entry.last.state === 'claimed' ? `${entry.last.slot}|${entry.last.slotAt}` : null
    }

    /** Frees every Stop whose claim is gone: the run now shows another entry or no longer exists. */
    function pruneStopping(next: RunListing): void {
        const kept: Record<string, string> = {}
        for (const entry of next.entries) {
            const id = entry.fields === null ? null : entry.fields.id
            if (id !== null && Object.hasOwn(stopping, id) && claimMark(entry) === stopping[id]) {
                kept[id] = stopping[id]
            }
        }
        if (Object.keys(kept).length !== Object.keys(stopping).length) {
            stopping = kept
        }
    }

    // A change to the list in this page, a rescan after a command, and the tick all derive the list again.
    $effect(() => {
        void DBState.db.utilitySchedules
        untrack(() => { void refresh() })
    })
    onMount(() => {
        const stop = onRescanRequest(() => { void refresh() })
        const tick = setInterval(() => { void refresh() }, TICK_MS)
        const stopStatus = onRunnerStatus((next) => { runner = next })
        // The viewer's own poll saw the server's state change: a run another process claimed or settled shows without a timer here.
        const stopRevision = onNodeStateRevision(() => {
            if (onNode) {
                void refresh()
            }
        })
        // A change between the first read and the subscription is not lost.
        runner = currentRunnerStatus()
        requestPauseRead()
        return () => {
            clearInterval(tick)
            stop()
            stopStatus()
            stopRevision()
        }
    })

    const read = $derived(listing?.state ?? null)
    const entries = $derived(listing?.entries ?? [])
    // Off the app no arm store exists: the list is read-only and nothing offers a change.
    const offApp = $derived(read !== null && read.ok === false && read.reason === 'unsupported')
    // A Node page: its note answered with anything but "not a Node store".
    const onNode = $derived(note !== null && note.kind !== 'not-node')
    const nodeLines = $derived(note === null ? [] : nodeRunnerLines(note, localZone(), (read?.ok === true ? read.caps : capsOf(undefined)).lateMinutes))
    // Run now, Stop and Unpair wait for an answered note; a stale or unreadable one still offers them (only arming refuses), and a
    // process that does not hold the schedule lock offers none (the server refuses every write there).
    const nodeActionsOpen = $derived(note !== null && (note.kind === 'paired' || note.kind === 'unpaired' || note.kind === 'unknown'))
    const nodeUnpairOpen = $derived(note !== null && note.kind === 'paired')
    const stateOk = $derived(read !== null && read.ok === true)
    const readFailure = $derived(read !== null && read.ok === false && read.reason === 'failed' ? failureText({ reason: 'store-refused' }) : '')
    const groups = $derived(GROUP_ORDER.map((group) => ({
        group,
        label: groupTitle(group),
        items: entries.filter((entry) => entry.group === group).sort((a, b) => a.view.index - b.view.index),
    })).filter((section) => section.items.length > 0))

    function keyOf(entry: RunListEntry): string {
        return entry.view.status === 'unreadable' ? `entry-${entry.view.index}` : entry.view.envelope.id
    }

    function titleOf(entry: RunListEntry): string {
        if (entry.conversationGone) {
            return language.reminders.conversationDeleted
        }
        return entry.title ?? language.reminders.untitledConversation
    }

    function daysOf(repeat: WallRepeat): number[] | null {
        switch (repeat.kind) {
            case 'once': return null
            case 'daily': return ALL_DAYS
            case 'weekdays': return WEEKDAYS
            case 'weekly': return repeat.days
            // A week strip would read as once a day or every week, so these rows show the sentence.
            case 'hours':
            case 'monthly': return null
        }
    }

    function canEdit(entry: RunListEntry): boolean {
        return stateOk && entry.fields !== null && !entry.conversationGone && entry.group !== 'newer'
    }

    function canPause(entry: RunListEntry): boolean {
        return !offApp && entry.fields !== null && entry.group !== 'newer'
    }

    /** The waiting calls of this schedule, the first to end first. */
    function questionsOf(id: string) {
        return pausedQuestions.rows.filter((row) => row.id === id).sort((a, b) => a.expires - b.expires)
    }

    function canRunNow(entry: RunListEntry): boolean {
        return (runner !== 'no-host' || nodeActionsOpen) && $pageStorageModeStore.kind !== 'read-only' && runNowEligibility(entry).ok
    }

    function canStop(entry: RunListEntry): boolean {
        return nodeActionsOpen && $pageStorageModeStore.kind !== 'read-only' && entry.fields !== null && claimMark(entry) !== null
    }

    async function onStop(entry: RunListEntry): Promise<void> {
        const mark = claimMark(entry)
        if (entry.fields === null || mark === null) {
            return
        }
        const id = entry.fields.id
        await run(async () => {
            if (Object.hasOwn(stopping, id)) {
                return { ok: true }
            }
            stopping = { ...stopping, [id]: mark }
            const result = await stopRun(id)
            if (result.ok === false) {
                const { [id]: _freed, ...rest } = stopping
                stopping = rest
            }
            return result
        })
    }

    async function onStopQuestion(row: (typeof pausedQuestions.rows)[number]): Promise<void> {
        await run(async () => {
            if (stoppedQuestions[row.key] === row.question) {
                return { ok: true }
            }
            stoppedQuestions = { ...stoppedQuestions, [row.key]: row.question }
            const result = await stopRun(row.id, { key: row.key, slot: row.slot, slotAt: row.slotAt })
            if (result.ok === false) {
                const { [row.key]: _freed, ...rest } = stoppedQuestions
                stoppedQuestions = rest
            }
            requestPauseRead()
            return result
        })
    }

    async function onUnpair(): Promise<void> {
        if (busy || !(await alertConfirm(language.scheduledRuns.nodeUnpairConfirm))) {
            return
        }
        busy = true
        actionError = ''
        actionNote = ''
        try {
            const result = await runnerUnpair()
            if (result === 'not-holder') {
                actionError = language.scheduledRuns.nodeNotHolder
            } else if (result === 'failed') {
                actionError = language.scheduledRuns.nodeUnpairFailed
            }
        } catch (error) {
            console.error('Scheduled runs: Unpair failed:', error)
            actionError = language.scheduledRuns.nodeUnpairFailed
        } finally {
            busy = false
            await refresh()
        }
    }

    async function onRunNow(entry: RunListEntry): Promise<void> {
        if (busy || runNowId !== null || entry.fields === null) {
            return
        }
        runNowId = entry.fields.id
        actionError = ''
        actionNote = ''
        try {
            const outcome = await runNowAction(entry)
            if (outcome.kind === 'error') {
                actionError = outcome.text
            } else if (outcome.kind === 'note') {
                actionNote = outcome.text
            }
        } catch (error) {
            console.error('Scheduled runs: Run now failed:', error)
            actionError = language.scheduledRuns.failGeneric
        } finally {
            runNowId = null
            await refresh()
        }
    }

    async function run(action: () => RunDone | Promise<RunDone>): Promise<void> {
        if (busy) {
            return
        }
        busy = true
        actionError = ''
        actionNote = ''
        try {
            const result = await action()
            if (result.ok === false) {
                actionError = failureText(result)
            }
        } catch (error) {
            console.error('Scheduled runs: An action failed:', error)
            actionError = language.scheduledRuns.failGeneric
        } finally {
            busy = false
            await refresh()
        }
    }

    /** The box follows the stored switch again (a refused or ignored change leaves nothing to show but the stored value). */
    function revertSwitch(): void {
        switchShown = read !== null && read.ok === true && read.switchOn
    }

    async function onSwitch(on: boolean): Promise<void> {
        if (busy || confirming) {
            revertSwitch()
            return
        }
        if (on) {
            confirming = true
            let ok: boolean
            try {
                ok = await alertConfirm(onNode
                    ? language.scheduledRuns.switchConfirmNode
                    : isAndroidTransport() ? language.scheduledRuns.switchConfirmAndroid : language.scheduledRuns.switchConfirmDesktop)
            } finally {
                confirming = false
            }
            if (!ok) {
                revertSwitch()
                return
            }
        }
        await run(() => setScheduleSwitch(on))
        if (on) {
            void askAboutBattery()
        }
    }

    async function onDelete(entry: RunListEntry): Promise<void> {
        if (!(await alertConfirm(language.scheduledRuns.deleteConfirm))) {
            return
        }
        await run(() => deleteRun(entry.view))
    }

    function openCard(entry: RunListEntry): void {
        if (entry.fields !== null) {
            editing = { view: entry.view, fields: entry.fields, auth: entry.auth }
        }
    }
</script>

{#if listing !== null && read !== null}
    <section class="mt-8 mb-6" aria-labelledby="scheduled-runs-title" data-testid="scheduled-runs-section">
        <h3 id="scheduled-runs-title" class="mb-2 text-lg font-semibold">{language.scheduledRuns.sectionTitle}</h3>

        {#if offApp}
            {#if note !== null && note.kind === 'no-runner'}
                <p class="mb-4 text-textcolor2" data-testid="scheduled-runs-no-runner">{language.scheduledRuns.nodeNoRunner}</p>
            {:else}
                <p class="mb-4 text-textcolor2" data-testid="scheduled-runs-off-app">{language.scheduledRuns.offAppNote}</p>
            {/if}
        {:else}
            {#if read.ok === true}
                <div class="mb-1">
                    <CheckInput bind:check={switchShown} disabled={busy} onChange={(on) => { void onSwitch(on) }} name={language.scheduledRuns.switchLabel} />
                </div>
                {#if read.switchOn && $pageStorageModeStore.kind !== 'read-only' && runnerStatusText(runner) !== null}
                    <p class="mb-4 text-sm {runner === 'gave-up' ? 'text-draculared' : 'text-textcolor2'}" role="status" data-testid="scheduled-runs-runner-status">{runnerStatusText(runner)}</p>
                {/if}
            {/if}
            {#each nodeLines as line (line.key)}
                <p class="mb-3 text-sm {line.tone === 'warn' ? 'text-draculared' : 'text-textcolor2'}" role="status" data-testid="scheduled-runs-node-{line.key}">{line.text}</p>
            {/each}
            {#if nodeUnpairOpen}
                <div class="mb-4">
                    <span class="contents" data-testid="scheduled-runs-node-unpair"><Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void onUnpair() }}>{language.scheduledRuns.nodeUnpair}</Button></span>
                </div>
            {/if}
        {/if}

        {#if read.ok === false && read.reason === 'unreadable'}
            <p class="mb-4 rounded-md border border-draculared p-3 text-textcolor" role="status" data-testid="scheduled-runs-state-banner">{language.scheduledRuns.stateUnreadableBanner}</p>
        {/if}
        {#if read.ok === true && read.dayUnreadable}
            <p class="mb-4 rounded-md border border-draculared p-3 text-textcolor" role="status" data-testid="scheduled-runs-day-banner">{language.scheduledRuns.dayUnreadableBanner}</p>
        {/if}
        {#if read.ok === false && read.reason === 'sealed'}
            <p class="mb-4 rounded-md border border-draculared p-3 text-textcolor" role="status" data-testid="scheduled-runs-sealed-note">{language.scheduledRuns.sealedNote}</p>
        {/if}
        {#if actionError !== '' || readFailure !== ''}
            <p class="mb-4 text-draculared" role="alert" data-testid="scheduled-runs-action-error">{actionError !== '' ? actionError : readFailure}</p>
        {/if}
        {#if actionNote !== ''}
            <p class="mb-4 text-textcolor2" role="status" data-testid="scheduled-runs-action-note">{actionNote}</p>
        {/if}

        {#if !offApp}
            <ScheduledRunLimits state={read} onsaved={() => { void refresh() }} />
        {/if}

        {#if entries.length === 0 && !listing.listUnreadable && !offApp}
            <p class="mb-4 text-textcolor2" data-testid="scheduled-runs-empty">{language.scheduledRuns.empty}</p>
        {/if}

        {#each groups as section (section.group)}
            <div class="mb-6" role="group" aria-labelledby="scheduled-runs-heading-{section.group}" data-testid="scheduled-runs-group-{section.group}">
                <h4 id="scheduled-runs-heading-{section.group}" class="mb-2 font-semibold">{section.label}</h4>
                <ul class="flex flex-col gap-3">
                    {#each section.items as entry (keyOf(entry))}
                        {@const fields = entry.fields}
                        {@const days = fields === null ? null : daysOf(fields.repeat)}
                        <li class="rounded-md border border-darkborderc p-3" data-testid="scheduled-run-item">
                            {#if fields !== null}
                                <div class="flex flex-wrap items-baseline justify-between gap-2">
                                    <p class="text-xl font-semibold tabular-nums text-textcolor" data-testid="scheduled-run-time">{formatRunTime(fields.h, fields.m)}</p>
                                    {#if entry.group === 'paused'}
                                        <span class="text-sm text-textcolor2" data-testid="scheduled-run-paused">{language.scheduledRuns.paused}</span>
                                    {/if}
                                </div>
                                <p class="whitespace-pre-wrap break-words text-textcolor" data-testid="scheduled-run-text">{fields.text}</p>
                                <p class="text-sm text-textcolor2 break-words" data-testid="scheduled-run-meta">{titleOf(entry)}</p>
                                {#if entry.presetName !== null}
                                    <p class="text-sm text-textcolor2 break-words" data-testid="scheduled-run-preset">{language.scheduledRuns.runsWith(entry.presetName)}</p>
                                {/if}
                                <div class="my-1 flex items-center gap-2" data-testid="scheduled-run-repeat">
                                    {#if days === null}
                                        <span class="text-sm text-textcolor2">{repeatSummary(fields.repeat)}</span>
                                    {:else}
                                        <WeekStrip {days} />
                                        <span class="sr-only">{repeatSummary(fields.repeat)}</span>
                                    {/if}
                                </div>
                                {#if entry.group !== 'newer'}
                                    {#if entry.nextAt !== null}
                                        <p class="text-sm text-textcolor2" data-testid="scheduled-run-next">{nextLine(entry.nextAt, nodeZone ?? undefined)}</p>
                                    {/if}
                                    {#if entry.last !== null}
                                        <p class="text-sm text-textcolor2" data-testid="scheduled-run-last">{lastRunLine(entry.last, nodeZone ?? undefined, entry.lastUnfinished)}</p>
                                        {@const lastReason = entry.lastUnfinished ? language.scheduledRuns.lastReasonUnfinished : lastReasonText(entry.last)}
                                        {#if lastReason !== null}
                                            <p class="text-sm text-textcolor2" data-testid="scheduled-run-last-reason">{lastReason}</p>
                                        {/if}
                                    {/if}
                                {/if}
                                {#each questionsOf(fields.id) as row (row.key)}
                                    <div class="mt-1 flex flex-wrap items-center gap-2" data-testid="scheduled-run-question">
                                        <p class="text-sm text-textcolor">{pauseStateText(row, nodeZone ?? undefined)}</p>
                                        {#if row.state === 'waiting' && !row.expired}
                                            <span class="contents" data-testid="scheduled-run-answer"><Button className="min-h-11" styled="outlined" onclick={() => { answerPausedQuestion(row.key) }}>{language.scheduledRuns.pauseAnswer}</Button></span>
                                        {/if}
                                        {#if row.state === 'continuing' && (runner !== 'no-host' || nodeActionsOpen) && $pageStorageModeStore.kind !== 'read-only'}
                                            <span class="contents" data-testid="scheduled-run-question-stop"><Button className="min-h-11" styled="outlined" disabled={busy || stoppedQuestions[row.key] === row.question} onclick={() => { void onStopQuestion(row) }}>{language.utility.stop}</Button></span>
                                        {/if}
                                    </div>
                                {/each}
                            {/if}
                            {#if entry.group === 'needs-confirmation'}
                                <p class="text-sm text-textcolor2" data-testid="scheduled-run-note">{language.scheduledRuns.needsConfirmationNote}</p>
                            {:else if entry.group === 'newer'}
                                <p class="text-sm text-textcolor2" data-testid="scheduled-run-note">{language.scheduledRuns.newerNote}</p>
                            {/if}
                            {#if !offApp}
                                <div class="mt-2 flex flex-wrap gap-2">
                                    {#if canRunNow(entry)}
                                        <span class="contents" data-testid="scheduled-run-now"><Button className="min-h-11" styled="outlined" disabled={busy || runNowId !== null} onclick={() => { void onRunNow(entry) }}>{language.scheduledRuns.runNow}</Button></span>
                                    {/if}
                                    {#if canStop(entry)}
                                        <span class="contents" data-testid="scheduled-run-stop"><Button className="min-h-11" styled="outlined" disabled={busy || (entry.fields !== null && Object.hasOwn(stopping, entry.fields.id))} onclick={() => { void onStop(entry) }}>{language.utility.stop}</Button></span>
                                    {/if}
                                    {#if canEdit(entry)}
                                        <Button className="min-h-11" styled="outlined" disabled={busy || runNowId === entry.fields?.id} onclick={() => { openCard(entry) }}>{language.scheduledRuns.edit}</Button>
                                    {/if}
                                    {#if canEdit(entry) && entry.group === 'needs-confirmation'}
                                        <Button className="min-h-11" styled="outlined" disabled={busy || runNowId === entry.fields?.id} onclick={() => { openCard(entry) }}>{language.scheduledRuns.turnOnAgain}</Button>
                                    {/if}
                                    {#if canPause(entry)}
                                        <Button className="min-h-11" styled="outlined" disabled={busy || runNowId === entry.fields?.id} onclick={() => { void run(() => setRunPaused(entry.view, entry.group !== 'paused')) }}>{entry.group === 'paused' ? language.scheduledRuns.resume : language.scheduledRuns.pause}</Button>
                                    {/if}
                                    <Button className="min-h-11" styled="outlined" disabled={busy || runNowId === entry.fields?.id} onclick={() => { void onDelete(entry) }}>{language.scheduledRuns.delete}</Button>
                                </div>
                            {/if}
                            {#if editing !== null && fields !== null && editing.view.raw === entry.view.raw}
                                <div class="mt-3">
                                    <ScheduleRunCard
                                        conversationId={fields.conversationId}
                                        editing={editing}
                                        onclose={() => { editing = null }}
                                        onsaved={() => { void refresh() }}
                                    />
                                </div>
                            {/if}
                        </li>
                    {/each}
                </ul>
            </div>
        {/each}

        {#if nodeUnpairOpen}
            <ScheduledRunPlugins />
        {/if}

        <!-- Every page of the Node server, with or without a runner, so that push can always be turned off. -->
        {#if onNode}
            <PushDevices />
        {/if}
    </section>
{/if}
