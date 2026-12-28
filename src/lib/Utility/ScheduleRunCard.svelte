<script lang="ts">
    import { language } from 'src/lang'
    import { alertToast } from 'src/ts/alert'
    import { nodeProgramState } from 'src/ts/process/mcp/nodePrograms'
    import { createRun, editRun, prepareRun, type RunFields, type RunInput, type RunRepeatInput } from 'src/ts/process/utility/schedules/runCommands'
    import { failureText, limitsText, nodeZoneLine, runTimesText } from 'src/ts/process/utility/schedules/runCopy'
    import { lastNodeRunnerNote, lastNodeRunnerZone, readNodeRunnerNote } from 'src/ts/process/utility/schedules/nodeRunnerNote'
    import { localZone } from 'src/ts/process/utility/schedules/remindRuntime'
    import { pauseNoticesPossible } from 'src/ts/process/utility/schedules/pauseNotify'
    import { dayHours, HOUR_STEPS, wallFieldsAt, type HourStep, type WallRepeat } from 'src/ts/process/utility/schedules/scheduleDue'
    import { SCHEDULE_TEXT_MAX_CODE_POINTS, type ScheduleView } from 'src/ts/process/utility/schedules/scheduleList'
    import type { ScheduleOnException } from 'src/ts/process/utility/schedules/scheduleRunRule'
    import type { ScheduleArmAuth, ScheduleServicePick } from 'src/ts/process/utility/schedules/scheduleState'
    import { fileOperationFolders, fileOperationLimits, fileOperationsAvailable, libraryPrivateAllowed, libraryServersAvailable, pauseAvailable, scheduleHostKind, scheduleToolHost, serverUndoLimits } from 'src/ts/process/utility/schedules/scheduleToolHost'
    import { requestNotifications } from 'src/ts/gui/notificationPermission'
    import { isMobile } from 'src/ts/platform'
    import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import { isAndroidTransport } from 'src/ts/storage/tauriByteTransport'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import CheckInput from '../UI/GUI/CheckInput.svelte'
    import ScheduleRunPlugin from './ScheduleRunPlugin.svelte'
    import ScheduleRunServices, { isProgramPick, keptPicks } from './ScheduleRunServices.svelte'
    import WeekStrip from './WeekStrip.svelte'

    interface Props {
        /** The saved Utility or Hybrid conversation a new run belongs to. */
        conversationId: string
        /** Set to edit a run, or to turn it on again with its stored fields; `fields` then holds what it says now. */
        editing?: { view: ScheduleView, fields: RunFields, auth?: ScheduleArmAuth }
        onclose: () => void
        /** Called once after a save, before the card closes. */
        onsaved?: () => void
    }
    let { conversationId, editing, onclose, onsaved }: Props = $props()

    const uid = $props.id()
    type RepeatKind = RunRepeatInput['kind']
    const REPEAT_KINDS: RepeatKind[] = ['once', 'daily', 'weekdays', 'weekly', 'hours', 'monthly']
    const MONTH_DAYS = Array.from({ length: 31 }, (_, index) => index + 1)
    const DEFAULT_STEP: HourStep = 4

    function pad(value: number): string {
        return String(value).padStart(2, '0')
    }

    /** The wall clock one hour from now in the zone this page reads times in: the server runner's on a Node page, else the device's. */
    function aheadFields(): { date: string, h: number, m: number } {
        return wallFieldsAt(Date.now() + 60 * 60 * 1000, lastNodeRunnerZone() ?? localZone())
    }

    function dayOfMonth(date: string): number {
        return Number(date.slice(8))
    }

    /** A new run starts daily at the time one hour ahead on the page's zone; an edit starts from what the run says now. */
    function startValues(): { text: string, time: string, kind: RepeatKind, date: string, days: number[], every: HourStep, monthDay: number } {
        const ahead = aheadFields()
        const fallbackDate = ahead.date
        if (editing !== undefined) {
            const { text, h, m, repeat } = editing.fields
            return {
                text, time: `${pad(h)}:${pad(m)}`, kind: repeat.kind,
                date: repeat.kind === 'once' ? repeat.date : fallbackDate,
                days: repeat.kind === 'weekly' ? [...repeat.days] : [],
                every: repeat.kind === 'hours' ? repeat.every : DEFAULT_STEP,
                monthDay: repeat.kind === 'monthly' ? repeat.day : dayOfMonth(repeat.kind === 'once' ? repeat.date : fallbackDate),
            }
        }
        return {
            text: '', time: `${pad(ahead.h)}:${pad(ahead.m)}`, kind: 'daily', date: fallbackDate, days: [],
            every: DEFAULT_STEP, monthDay: dayOfMonth(fallbackDate),
        }
    }

    const start = startValues()
    let text = $state(start.text)
    let time = $state(start.time)
    let kind = $state<RepeatKind>(start.kind)
    let date = $state(start.date)
    let days = $state<number[]>(start.days)
    let every = $state(start.every)
    let monthDay = $state(start.monthDay)
    let monthDayTouched = false
    /** The daily run limit in force; 0 until the preview answered, and while the limit is off. */
    let runsPerDay = $state(0)
    /** The hours of one day the chosen interval runs at; empty without a whole time. */
    let dayTimes = $derived.by(() => {
        const match = /^(\d{2}):(\d{2})$/.exec(time)
        if (match === null) {
            return { hours: [] as number[], minute: 0 }
        }
        const repeat: WallRepeat = { kind: 'hours', every }
        return { hours: dayHours(Number(match[1]), repeat), minute: Number(match[2]) }
    })
    // A field the person typed in is never rewritten by a later answer of the server's zone.
    let timeTouched = false
    let dateTouched = false
    /** The line naming the zone the times use; empty off Node pages and until the first status read answered. */
    let zoneLine = $state('')
    let error = $state('')
    let busy = $state(false)
    let runsWith = $state('')
    let limits = $state('')
    let usesMemory = $state(false)
    let knownWindow = $state(false)
    const android = isAndroidTransport()
    let count = $derived([...text].length)

    // On a Node page the times are the server runner's: read its zone on open, show the line, and move the untouched defaults.
    $effect(() => {
        let current = true
        void readNodeRunnerNote().then((note) => {
            if (!current || note.kind === 'not-node') {
                return
            }
            const known = lastNodeRunnerNote()
            zoneLine = known !== null && known.kind === 'paired' ? nodeZoneLine(known, localZone()) : language.scheduledRuns.nodeZoneUnknown(localZone())
            const ahead = aheadFields()
            if (editing === undefined && !timeTouched) {
                time = `${pad(ahead.h)}:${pad(ahead.m)}`
            }
            if (!dateTouched && (editing === undefined || editing.fields.repeat.kind !== 'once')) {
                date = ahead.date
            }
            if (editing === undefined && !dateTouched && !monthDayTouched) {
                monthDay = dayOfMonth(ahead.date)
            }
        }).catch((caught) => {
            console.error('Scheduled runs: The card could not read the runner zone:', caught)
        })
        return () => { current = false }
    })

    // Tool authority. `toolHost` is null until the seam has answered; Save waits for it. The full controls need a tool host and a
    // conversation with an assistant; elsewhere an item already marked `tools` shows one switch that can only be turned off.
    type ExceptionChoice = ScheduleOnException | 'pause'
    function startAuthority(): { tools: boolean, files: boolean, deletes: boolean, appData: boolean, onException: ExceptionChoice, pauseHours: number } {
        return {
            tools: editing?.fields.tools ?? false, files: editing?.auth?.files ?? false, deletes: editing?.auth?.deletes === true, appData: editing?.auth?.appData === true, onException: editing?.fields.onException ?? 'deny',
            pauseHours: editing?.fields.pauseHours ?? 24,
        }
    }
    const authorityStart = startAuthority()
    const markedAtOpen = authorityStart.tools
    let toolHost = $state<boolean | null>(null)
    // Which page this is, for the words; set no later than `toolHost`.
    let hostKind = $state<'node' | 'desktop' | null>(null)
    /** Whether a plugin answers the preset's model, so a run on it gets no tools. */
    let pluginModel = $state(false)
    let pluginModelId = $state<string | null>(null)
    /** Whether the chat's or assistant's auto-approve choice lets the run change files without a saved approval. */
    let autoApprove = $state(false)
    let assistantName = $state<string | null>(null)
    let assistantId = $state<string | null>(null)
    // The folders a desktop run would use; null until they are listed, and where they cannot be.
    let folders = $state<{ names: string[], newFiles: number, deletable: boolean } | null>(null)
    let previewOk = $state(false)
    let tools = $state(authorityStart.tools)
    let files = $state(authorityStart.files)
    // May delete files; off unless the person ticks it, and only with file operations.
    let deletes = $state(authorityStart.deletes)
    // May change characters and settings; off unless the person ticks it.
    let appData = $state(authorityStart.appData)
    /** The page has no Web Locks (plain http), so its histories last only until it reloads; the test the history's claim makes. */
    const noWebLocks = typeof navigator === 'undefined' || !navigator.locks
    let onException = $state<ExceptionChoice>(authorityStart.onException)
    let fileLimits = $state<{ changes: number, megabytes: number } | null>(null)
    /** What Undo keeps on this page's server; null on the desktop, whose limits are fixed, and while unknown. */
    let serverUndo = $state<{ changes: number, megabytes: number, days: number } | null>(null)
    // Whether this page can offer file operations. It is assigned from the seam's answer no later than `toolHost`, so Save cannot be pressed before it is known.
    let filesHost = $state(false)
    // The picks start as the arm stores them, each with the definition hash it was ticked with.
    function startPicks(): ScheduleServicePick[] {
        return (editing?.auth?.services ?? []).map(({ id, hash }) => ({ id, hash }))
    }
    let picks = $state(startPicks())
    // One switch per kind of server. Until programs are known to be startable here, the online switch stands for every pick.
    let external = $state(startPicks().length > 0)
    let programs = $state(false)
    /** Whether a run can start local programs: the desktop app, or a server with programs on. Set before `toolHost`. */
    let programsHost = $state(false)
    // The switches are split by kind once, so a later answer never changes what the person chose.
    let switchesSplit = false
    // Whether this page can list servers, and whether its server reaches private addresses; both are set before `toolHost`.
    let servicesHost = $state(false)
    let privateAllowed = $state(false)
    const EXCEPTIONS: ScheduleOnException[] = ['deny', 'skip', 'notify']
    // A stored pause stays shown and saved, also where this page cannot offer it.
    const storedPause = authorityStart.onException === 'pause'
    const PAUSE_HOURS = [1, 6, 24, 72, 168]
    const startHours = authorityStart.pauseHours
    // A stored time that is not one of the five is one more choice, so a save cannot change it unseen.
    const hourChoices = PAUSE_HOURS.includes(startHours) ? PAUSE_HOURS : [...PAUSE_HOURS, startHours].sort((a, b) => a - b)
    let pauseHours = $state(startHours)
    // Hours the person did not choose are never written over the stored ones.
    let hoursTouched = false
    /** Whether the server holds waiting calls; set before `toolHost`. A pause is offered only with `filesHost` too. */
    let pauseHost = $state(false)
    /** Whether a run on the preset Save will store goes on and replies after an answer. */
    let goesOn = $state(false)
    let noticesPossible = $state(false)
    let permissionAsked = false
    let askingPermission = $state(false)
    let pauseOffered = $derived(pauseHost && filesHost)
    /** Only then can a run pause, so only then do the card's words speak of it. */
    let pauseInForce = $derived(pauseOffered && tools && files && onException === 'pause')
    let exceptionChoices = $derived<ExceptionChoice[]>(pauseOffered || storedPause ? [...EXCEPTIONS, 'pause'] : EXCEPTIONS)
    let filesLimits = $derived(fileLimits === null ? ''
        : hostKind === 'desktop' && autoApprove ? language.scheduledRuns.cardFilesAutoApproved
        : hostKind === 'desktop' && pauseInForce ? language.scheduledRuns.cardFilesLimitsDesktopPause(fileLimits.changes, folders?.newFiles ?? 0, fileLimits.megabytes)
        : hostKind === 'desktop' ? language.scheduledRuns.cardFilesLimitsDesktop(fileLimits.changes, folders?.newFiles ?? 0, fileLimits.megabytes)
        : pauseInForce ? language.scheduledRuns.cardFilesLimitsPause(fileLimits.changes, fileLimits.megabytes)
            : language.scheduledRuns.cardFilesLimits(fileLimits.changes, fileLimits.megabytes))
    let deletesOn = $derived(tools && files && deletes)
    let undoLine = $derived(hostKind === 'desktop' ? language.scheduledRuns.cardFilesUndo
        : serverUndo === null ? '' : language.scheduledRuns.cardFilesUndoServer(serverUndo.changes, serverUndo.megabytes, serverUndo.days))
    // What a file says could leave the PC only while the run also reaches a server or starts a program (MC-17053,
    // MC-17331). A schedule's model formats offer no search of the provider's own.
    let filesOnline = $derived(hostKind === 'desktop' && tools && files && servicesHost && servicesInput().length > 0)
    let fullControls = $derived(toolHost === true && assistantName !== null)
    let appDataReadingOff = $derived(assistantId !== null && findAssistant(assistantId)?.readsAppData !== true)
    let offSwitch = $derived(toolHost !== null && !fullControls && markedAtOpen)

    // The preset line is what Save will store now, so it is read for a new run, an edit and Turn on again alike.
    $effect(() => {
        const id = conversationId
        let current = true
        const hostAnswer = scheduleToolHost().catch(() => false)
        const kindAnswer = scheduleHostKind().catch(() => null)
        const filesAnswer = fileOperationsAvailable().catch(() => false)
        const servicesAnswer = libraryServersAvailable().catch(() => false)
        const privateAnswer = libraryPrivateAllowed().catch(() => false)
        // Asked only where there are file operations to pause for.
        const pauseAnswer = filesAnswer.then((ok) => ok ? pauseAvailable() : false).catch(() => false)
        const programsAnswer = kindAnswer.then(async (found) => found === 'desktop' || (found === 'node' && await nodeProgramState() === 'on')).catch(() => false)
        void prepareRun(id).then((prepared) => {
            if (!current) {
                return
            }
            if (prepared.ok === false) {
                runsWith = ''
                limits = ''
                assistantName = null
                assistantId = null
                previewOk = false
                runsPerDay = 0
                usesMemory = false
                knownWindow = false
                error = failureText(prepared)
                return
            }
            runsWith = language.scheduledRuns.runsWith(prepared.presetName)
            limits = limitsText(prepared.caps)
            runsPerDay = prepared.caps.runsPerDay
            usesMemory = prepared.usesMemory
            knownWindow = prepared.knownWindow === true
            assistantName = prepared.assistantName ?? null
            assistantId = prepared.assistantId ?? null
            autoApprove = prepared.autoApprove === true
            goesOn = prepared.goesOn === true
            pluginModel = prepared.pluginModel === true
            pluginModelId = prepared.pluginModelId ?? null
            previewOk = true
        }).catch((caught) => {
            console.error('Scheduled runs: The card could not read the preset:', caught)
        }).then(async () => {
            const host = await hostAnswer
            const filesOk = await filesAnswer
            const servicesOk = await servicesAnswer
            const privateOk = await privateAnswer
            const pauseOk = await pauseAnswer
            const kindFound = await kindAnswer
            const programsOk = await programsAnswer
            if (current) {
                if (programsOk && !switchesSplit) {
                    switchesSplit = true
                    const stored = DBState.db.utilityMcpServers
                    external = picks.some((pick) => !isProgramPick(stored, pick))
                    programs = picks.some((pick) => isProgramPick(stored, pick))
                }
                hostKind = kindFound
                filesHost = filesOk
                pauseHost = pauseOk
                noticesPossible = pauseOk && pauseNoticesPossible()
                servicesHost = servicesOk
                privateAllowed = privateOk
                programsHost = programsOk
                toolHost = host
            }
        })
        return () => { current = false }
    })

    $effect(() => {
        if (!fullControls || !filesHost) {
            fileLimits = null
            return
        }
        let current = true
        void fileOperationLimits().then((found) => {
            if (current) {
                fileLimits = found
            }
        }).catch((caught) => {
            console.error('Scheduled runs: The card could not read the file limits:', caught)
        })
        return () => { current = false }
    })

    $effect(() => {
        if (!fullControls || !filesHost || hostKind !== 'node') {
            serverUndo = null
            return
        }
        let current = true
        void serverUndoLimits().then((found) => {
            if (current) {
                serverUndo = found
            }
        })
        return () => { current = false }
    })

    $effect(() => {
        const id = assistantId
        if (!fullControls || !filesHost || hostKind !== 'desktop' || id === null) {
            folders = null
            return
        }
        let current = true
        void fileOperationFolders(id).then((found) => {
            if (current) {
                folders = found
            }
        }).catch((caught) => {
            console.error('Scheduled runs: The card could not list the folders:', caught)
        })
        return () => { current = false }
    })

    /** The browser shows its permission question only for a press, so nothing is awaited before the request. */
    function pickedException(value: ExceptionChoice): void {
        if (value !== 'pause' || permissionAsked || (hostKind !== 'desktop' && !isSecureContext) || isMobile) {
            return
        }
        permissionAsked = true
        askingPermission = true
        void requestNotifications().then(() => {
            noticesPossible = pauseNoticesPossible()
            askingPermission = false
        })
    }

    function exceptionLabel(value: ExceptionChoice): string {
        switch (value) {
            case 'deny': return language.scheduledRuns.cardExceptionDeny
            case 'skip': return language.scheduledRuns.cardExceptionSkip
            case 'notify': return language.scheduledRuns.cardExceptionNotify
            case 'pause': return language.scheduledRuns.cardExceptionPause
        }
    }

    /**
     * The picks a save writes. Where this page cannot list the servers, the stored picks go back unchanged. Where programs can
     * start, a local program's pick follows the Local programs switch and every other pick the External services switch;
     * elsewhere the one switch stands for all. A hash is never computed here: a server edited since its tick stays refused by the run.
     */
    function servicesInput(): ScheduleServicePick[] {
        if (!tools) {
            return []
        }
        const stored = DBState.db.utilityMcpServers
        const kept = !servicesHost ? picks : keptPicks(stored, picks).filter((pick) =>
            programsHost && isProgramPick(stored, pick) ? programs : external)
        return kept.map(({ id, hash }) => ({ id, hash }))
    }

    /** The authority this card sets: the full controls, or the removal of `tools` once the single switch was turned off; else none. */
    function authorityInput(): RunInput['authority'] {
        if (fullControls) {
            const services = servicesInput()
            const hours = onException === 'pause' && (!storedPause || hoursTouched) ? { pauseHours } : {}
            return { tools, files: tools && files && filesHost, onException, ...hours, ...(services.length === 0 ? {} : { services }), ...(tools && appData ? { appData: true as const } : {}), ...(filesHost && deletesOn ? { deletes: true as const } : {}) }
        }
        if (offSwitch && !tools) {
            return { tools: false, files: false, onException: 'deny' }
        }
        return undefined
    }

    function toggleDay(day: number): void {
        days = days.includes(day) ? days.filter((candidate) => candidate !== day) : [...days, day].sort((a, b) => a - b)
    }

    function repeatLabel(value: RepeatKind): string {
        switch (value) {
            case 'once': return language.scheduledRuns.repeatOnce
            case 'daily': return language.scheduledRuns.repeatDaily
            case 'weekdays': return language.scheduledRuns.repeatWeekdays
            case 'weekly': return language.scheduledRuns.repeatWeekly
            case 'hours': return language.scheduledRuns.repeatHours
            case 'monthly': return language.scheduledRuns.repeatMonthly
        }
    }

    function repeatInput(): RunRepeatInput | null {
        switch (kind) {
            case 'once': return date === '' ? null : { kind: 'once', date }
            case 'weekly': return { kind: 'weekly', days: [...days].sort((a, b) => a - b) }
            case 'daily': return { kind: 'daily' }
            case 'weekdays': return { kind: 'weekdays' }
            case 'hours': return { kind: 'hours', every }
            case 'monthly': return { kind: 'monthly', day: monthDay }
        }
    }

    async function save(): Promise<void> {
        if (busy) {
            return
        }
        const match = /^(\d{2}):(\d{2})$/.exec(time)
        const repeat = repeatInput()
        if (match === null || repeat === null) {
            error = language.scheduledRuns.failInvalidTime
            return
        }
        if (repeat.kind === 'weekly' && repeat.days.length === 0) {
            error = language.scheduledRuns.failInvalidDays
            return
        }
        const input: RunInput = { text, h: Number(match[1]), m: Number(match[2]), repeat }
        const authority = authorityInput()
        if (authority !== undefined) {
            input.authority = authority
        }
        busy = true
        error = ''
        try {
            const result = editing === undefined
                ? await createRun({ ...input, conversationId })
                : await editRun(editing.view, input)
            if (result.ok === false) {
                error = failureText(result)
                return
            }
            alertToast(!result.armed ? language.scheduledRuns.savedNotArmed : result.programsNotAllowed ? language.scheduledRuns.savedProgramsNotAllowed : language.scheduledRuns.saved)
            onsaved?.()
            onclose()
        } catch (caught) {
            console.error('Scheduled runs: The card could not save:', caught)
            error = language.scheduledRuns.failGeneric
        } finally {
            busy = false
        }
    }
</script>

<div
    class="flex flex-col gap-3 rounded-md border border-darkborderc bg-darkbg p-3 text-textcolor"
    role="group"
    aria-labelledby="{uid}-title"
    data-testid="schedule-run-card"
>
    <h3 id="{uid}-title" class="text-lg font-semibold">{editing === undefined ? language.scheduledRuns.cardTitle : language.scheduledRuns.cardEditTitle}</h3>
    <label class="flex flex-col gap-1">
        <span class="text-textcolor2">{language.scheduledRuns.cardMessage}</span>
        <textarea
            class="min-h-20 w-full resize-y rounded-md border border-darkborderc bg-transparent px-3 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            data-testid="schedule-run-text"
            aria-describedby={error !== '' ? `${uid}-error` : undefined}
            bind:value={text}
        ></textarea>
        {#if count > SCHEDULE_TEXT_MAX_CODE_POINTS * 0.9}
            <span class="text-sm {count > SCHEDULE_TEXT_MAX_CODE_POINTS ? 'text-draculared' : 'text-textcolor2'}" data-testid="schedule-run-count">{count} / {SCHEDULE_TEXT_MAX_CODE_POINTS}</span>
        {/if}
    </label>
    <label class="flex min-w-32 flex-col gap-1">
        <span class="text-textcolor2">{language.scheduledRuns.cardTime}</span>
        <input
            type="time"
            class="min-h-11 rounded-md border border-darkborderc bg-transparent px-3 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            data-testid="schedule-run-time"
            oninput={() => { timeTouched = true }}
            bind:value={time}
        />
    </label>
    {#if zoneLine !== ''}
        <p class="text-sm text-textcolor2" data-testid="schedule-run-zone">{zoneLine}</p>
    {/if}
    <div class="flex flex-col gap-1" role="radiogroup" aria-labelledby="{uid}-repeats">
        <span id="{uid}-repeats" class="text-textcolor2">{language.scheduledRuns.cardRepeats}</span>
        <div class="flex flex-wrap gap-2">
            {#each REPEAT_KINDS as value (value)}
                <label class="relative flex min-h-11 cursor-pointer items-center">
                    <input class="peer sr-only" type="radio" name="{uid}-repeat" value={value} data-testid="schedule-run-repeat-{value}" bind:group={kind} />
                    <span class="flex min-h-11 items-center rounded-md border border-darkborderc px-3 risu-focus-ring-peer {kind === value ? 'bg-selected text-textcolor' : 'bg-darkbutton text-textcolor2'}">{repeatLabel(value)}</span>
                </label>
            {/each}
        </div>
    </div>
    {#if kind === 'once'}
        <label class="flex min-w-40 flex-col gap-1">
            <span class="text-textcolor2">{language.scheduledRuns.cardDate}</span>
            <input
                type="date"
                class="min-h-11 rounded-md border border-darkborderc bg-transparent px-3 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                data-testid="schedule-run-date"
                oninput={() => { dateTouched = true }}
                bind:value={date}
            />
        </label>
    {:else if kind === 'weekly'}
        <div class="flex flex-col gap-1">
            <span class="text-textcolor2">{language.scheduledRuns.cardDays}</span>
            <WeekStrip {days} onToggle={toggleDay} label={language.scheduledRuns.cardDays} />
        </div>
    {:else if kind === 'hours'}
        <div class="flex flex-col gap-1">
            <label class="flex min-w-40 flex-col gap-1">
                <span class="text-textcolor2">{language.scheduledRuns.cardInterval}</span>
                <select
                    class="min-h-11 rounded-md border border-darkborderc bg-darkbg px-3 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                    data-testid="schedule-run-interval"
                    bind:value={every}
                >
                    {#each HOUR_STEPS as step (step)}
                        <option value={step}>{language.scheduledRuns.cardIntervalOption(step)}</option>
                    {/each}
                </select>
            </label>
            {#if dayTimes.hours.length > 0}
                <span class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="schedule-run-times">{language.scheduledRuns.cardRunsAt(runTimesText(dayTimes.hours, dayTimes.minute))}</span>
            {/if}
            {#if runsPerDay > 0 && dayTimes.hours.length > runsPerDay}
                <span class="text-sm text-textcolor2" data-testid="schedule-run-over-limit">{language.scheduledRuns.cardOverDayLimit(dayTimes.hours.length, runsPerDay)}</span>
            {/if}
            {#if hostKind === 'node'}
                <span class="text-sm text-textcolor2" data-testid="schedule-run-server-keeps">{language.scheduledRuns.cardServerKeeps}</span>
            {/if}
        </div>
    {:else if kind === 'monthly'}
        <div class="flex flex-col gap-1">
            <label class="flex min-w-40 flex-col gap-1">
                <span class="text-textcolor2">{language.scheduledRuns.cardMonthDay}</span>
                <select
                    class="min-h-11 rounded-md border border-darkborderc bg-darkbg px-3 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                    data-testid="schedule-run-month-day"
                    onchange={() => { monthDayTouched = true }}
                    bind:value={monthDay}
                >
                    {#each MONTH_DAYS as day (day)}
                        <option value={day}>{day}</option>
                    {/each}
                </select>
            </label>
            {#if monthDay >= 29}
                <span class="text-sm text-textcolor2" data-testid="schedule-run-month-short">{language.scheduledRuns.cardMonthShort}</span>
            {/if}
        </div>
    {/if}
    {#if runsWith !== ''}
        <div class="flex flex-col text-textcolor2" data-testid="schedule-run-runs-with">
            <span>{runsWith}</span>
            <span>{limits}</span>
        </div>
    {/if}
    {#if hostKind === 'node' && pluginModelId !== null}
        <ScheduleRunPlugin modelId={pluginModelId} />
    {/if}
    {#if knownWindow && (hostKind !== null || android)}
        <div class="flex flex-col gap-1">
            <span class="text-textcolor2" data-testid="schedule-run-summary">{language.scheduledRuns.cardSummaryNote}</span>
            {#if android}
                <span class="text-textcolor2" data-testid="schedule-run-summary-android">{language.scheduledRuns.cardSummaryNoteAndroid}</span>
            {/if}
        </div>
    {/if}
    {#if usesMemory}
        <div class="flex flex-col gap-1">
            <span class="text-textcolor2" data-testid="schedule-run-memory">{assistantName === null ? language.scheduledRuns.cardMemoryNoteCasual : language.scheduledRuns.cardMemoryNote}</span>
            {#if android}
                <span class="text-textcolor2" data-testid="schedule-run-memory-android">{language.scheduledRuns.cardMemoryNoteAndroid}</span>
            {/if}
            {#if tools && servicesInput().length > 0}
                <p class="text-sm text-draculared" data-testid="schedule-run-memory-online">{language.scheduledRuns.cardMemoryOnlineWarning}</p>
            {/if}
        </div>
    {/if}
    {#if fullControls}
        <div class="flex flex-col gap-1" data-testid="schedule-run-tools">
            <CheckInput bind:check={tools} name={language.scheduledRuns.cardToolsLabel} />
            <span class="text-sm text-textcolor2" data-testid="schedule-run-tools-note">{hostKind === 'desktop' ? language.scheduledRuns.cardToolsNoteDesktop : language.scheduledRuns.cardToolsNote(assistantName ?? '')}</span>
            {#if tools && pluginModel}
                <span class="text-sm text-textcolor2" data-testid="schedule-run-tools-plugin">{language.scheduledRuns.cardToolsPluginModel}</span>
            {/if}
        </div>
        <div class="flex flex-col gap-1" role="radiogroup" aria-labelledby="{uid}-exceptions" data-testid="schedule-run-exceptions">
            <span id="{uid}-exceptions" class="text-textcolor2">{language.scheduledRuns.cardExceptionLabel}</span>
            <div class="flex flex-wrap gap-2">
                {#each exceptionChoices as value (value)}
                    {@const enabled = tools && (value !== 'pause' || (pauseOffered && files))}
                    <label class="relative flex min-h-11 items-center {enabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}">
                        <input class="peer sr-only" type="radio" name="{uid}-exception" value={value} disabled={!enabled} data-testid="schedule-run-exception-{value}" bind:group={onException} onchange={() => pickedException(value)} />
                        <span class="flex min-h-11 items-center rounded-md border border-darkborderc px-3 risu-focus-ring-peer {onException === value ? 'bg-selected text-textcolor' : 'bg-darkbutton text-textcolor2'}">{exceptionLabel(value)}</span>
                    </label>
                {/each}
            </div>
        </div>
        {#if tools && pauseOffered && !files}
            <span class="text-sm text-textcolor2" data-testid="schedule-run-pause-files-off">{language.scheduledRuns.cardPauseFilesOff}</span>
        {/if}
        {#if pauseInForce}
            <div class="flex flex-col gap-1" data-testid="schedule-run-pause">
                <!-- With auto-approve on, the desktop app's file changes never stop to ask. -->
                {#if !(hostKind === 'desktop' && autoApprove)}
                    <span class="text-sm text-textcolor2" data-testid="schedule-run-pause-note">{goesOn ? language.scheduledRuns.cardPauseNote : language.scheduledRuns.cardPauseNoteNoReply}</span>
                {/if}
                <label class="flex min-w-40 flex-col gap-1">
                    <span class="text-textcolor2">{language.scheduledRuns.cardPauseHours}</span>
                    <select
                        class="min-h-11 rounded-md border border-darkborderc bg-darkbg px-3 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                        data-testid="schedule-run-pause-hours"
                        onchange={() => { hoursTouched = true }}
                        bind:value={pauseHours}
                    >
                        {#each hourChoices as hours (hours)}
                            <option value={hours}>{language.scheduledRuns.cardPauseHoursOption(hours)}</option>
                        {/each}
                    </select>
                </label>
                {#if !askingPermission && !noticesPossible}
                    <span class="text-sm text-textcolor2" data-testid="schedule-run-pause-in-app">{language.scheduledRuns.cardPauseInAppOnly}</span>
                {/if}
            </div>
        {/if}
        {#if filesHost}
            <div class="flex flex-col gap-1" data-testid="schedule-run-files">
                <CheckInput bind:check={files} name={language.scheduledRuns.cardFilesLabel} disabled={!tools} />
                <span class="text-sm text-textcolor2" data-testid="schedule-run-files-note">{hostKind === 'desktop' ? language.scheduledRuns.cardFilesNoteDesktop(assistantName ?? '') : language.scheduledRuns.cardFilesNote(assistantName ?? '')}</span>
                {#if folders !== null}
                    <span class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="schedule-run-files-folders">{folders.names.length === 0 ? language.scheduledRuns.cardFilesNoFolders(assistantName ?? '') : language.scheduledRuns.cardFilesFolders(folders.names)}</span>
                {/if}
                {#if tools && files && filesLimits !== ''}
                    <span class="text-sm text-textcolor2" data-testid="schedule-run-files-limits">{filesLimits}</span>
                    {#if !deletesOn}
                        <span class="text-sm text-textcolor2" data-testid="schedule-run-files-never-deleted">{language.scheduledRuns.cardFilesNeverDeleted}</span>
                        {#if hostKind === 'desktop'}
                            <span class="text-sm text-textcolor2" data-testid="schedule-run-files-undo">{undoLine}</span>
                        {/if}
                    {/if}
                {/if}
                {#if filesOnline}
                    <p class="text-sm text-draculared" data-testid="schedule-run-files-online">{language.scheduledRuns.cardFilesOnlineWarning}</p>
                {/if}
            </div>
        {/if}
        {#if filesHost}
            <div class="flex flex-col gap-1" data-testid="schedule-run-deletes">
                <CheckInput bind:check={deletes} name={language.scheduledRuns.cardDeletesLabel} disabled={!tools || !files} className="min-h-11" />
                {#if deletesOn}
                    <p class="text-sm text-draculared" data-testid="schedule-run-deletes-warning">{language.scheduledRuns.cardDeletesWarning}</p>
                    {#if undoLine !== ''}
                        <span class="text-sm text-textcolor2" data-testid="schedule-run-deletes-undo">{undoLine}</span>
                    {/if}
                    {#if fileLimits !== null}
                        <p class="text-sm text-draculared" data-testid="schedule-run-deletes-large">{language.scheduledRuns.cardDeletesLarge(fileLimits.megabytes)}</p>
                    {/if}
                    {#if folders !== null && folders.names.length > 0 && !folders.deletable}
                        <p class="text-sm text-textcolor2" data-testid="schedule-run-deletes-no-right">{language.scheduledRuns.cardDeletesNoRight}</p>
                    {/if}
                {/if}
            </div>
        {/if}
        <!-- The switch for what a run may change in the app itself. On a server a page makes the changes, so the words differ. -->
        {#if hostKind === 'desktop' || hostKind === 'node'}
            <div class="flex flex-col gap-1" data-testid="schedule-run-appdata">
                <CheckInput bind:check={appData} name={language.scheduledRuns.cardAppDataLabel} disabled={!tools} className="min-h-11" />
                {#if hostKind === 'node'}
                    <span class="text-sm text-textcolor2">{language.scheduledRuns.cardAppDataNoteServer}</span>
                    <span class="text-sm text-textcolor2">{language.scheduledRuns.cardAppDataRepeatNoteServer}</span>
                {:else}
                    <span class="text-sm text-textcolor2">{language.scheduledRuns.cardAppDataNote}</span>
                {/if}
                {#if pauseInForce}
                    <span class="text-sm text-textcolor2" data-testid="schedule-run-appdata-pause">{hostKind === 'node' ? language.scheduledRuns.cardAppDataPauseNoteServer : language.scheduledRuns.cardAppDataPauseNote}</span>
                {/if}
                {#if tools && appData}
                    <p class="text-sm text-draculared" data-testid="schedule-run-appdata-warning">{language.scheduledRuns.cardAppDataWarning}</p>
                    {#if hostKind === 'node' && noWebLocks}
                        <p class="text-sm text-draculared" data-testid="schedule-run-appdata-http">{language.scheduledRuns.cardAppDataHttpWarning}</p>
                    {/if}
                    {#if appDataReadingOff}
                        <p class="text-sm text-textcolor2" data-testid="schedule-run-appdata-reading-off">{language.scheduledRuns.cardAppDataReadingOff(assistantName ?? '')}</p>
                    {/if}
                {/if}
            </div>
        {/if}
        {#if servicesHost}
            <div class="flex flex-col gap-1" data-testid="schedule-run-services">
                <CheckInput bind:check={external} name={language.scheduledRuns.cardExternalLabel} disabled={!tools} className="min-h-11" />
                <span class="text-sm text-textcolor2">{language.scheduledRuns.cardExternalNote}</span>
                {#if tools && external}
                    <p id="{uid}-external-warning" class="text-sm text-draculared" data-testid="schedule-run-services-warning">{language.scheduledRuns.cardExternalWarning}</p>
                    <ScheduleRunServices kind="http" bind:picks {privateAllowed} desktop={hostKind === 'desktop'} split={programsHost} describedBy="{uid}-external-warning" />
                {/if}
            </div>
        {/if}
        {#if servicesHost && programsHost}
            <div class="flex flex-col gap-1" data-testid="schedule-run-programs">
                <CheckInput bind:check={programs} name={language.scheduledRuns.cardProgramsLabel} disabled={!tools} className="min-h-11" />
                <span class="text-sm text-textcolor2">{hostKind === 'node' ? language.scheduledRuns.cardProgramsNoteServer : language.scheduledRuns.cardProgramsNote}</span>
                {#if tools && programs}
                    <p id="{uid}-programs-warning" class="text-sm text-draculared" data-testid="schedule-run-programs-warning">{hostKind === 'node' ? language.scheduledRuns.cardProgramsWarningServer : language.scheduledRuns.cardProgramsWarning}</p>
                    <ScheduleRunServices kind="stdio" bind:picks {privateAllowed} desktop={hostKind === 'desktop'} split describedBy="{uid}-programs-warning" />
                {/if}
            </div>
        {/if}
    {:else if offSwitch}
        <div class="flex flex-col gap-1" data-testid="schedule-run-tools-off">
            <CheckInput bind:check={tools} name={language.scheduledRuns.cardToolsOffLabel} disabled={!tools} />
            {#if toolHost === false}
                <span class="text-sm text-textcolor2">{language.scheduledRuns.cardToolsOffNote}</span>
            {:else if previewOk}
                <span class="text-sm text-textcolor2">{language.scheduledRuns.cardToolsOffNoteNoAssistant}</span>
            {/if}
        </div>
    {/if}
    {#if error !== ''}
        <p id="{uid}-error" class="text-draculared" role="alert" data-testid="schedule-run-error">{error}</p>
    {/if}
    <div class="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy || toolHost === null} onclick={() => { void save() }}>{language.scheduledRuns.cardSave}</Button>
        <Button className="min-h-11" styled="outlined" onclick={onclose}>{language.scheduledRuns.cardCancel}</Button>
    </div>
</div>
