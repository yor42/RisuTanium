<script lang="ts">
    import { language } from 'src/lang'
    import { alertToast } from 'src/ts/alert'
    import { createRun, editRun, prepareRun, type RunFields, type RunInput, type RunRepeatInput } from 'src/ts/process/utility/schedules/runCommands'
    import { failureText } from 'src/ts/process/utility/schedules/runCopy'
    import { SCHEDULE_TEXT_MAX_CODE_POINTS, type ScheduleView } from 'src/ts/process/utility/schedules/scheduleList'
    import Button from '../UI/GUI/Button.svelte'
    import WeekStrip from './WeekStrip.svelte'

    interface Props {
        /** The saved Utility or Hybrid conversation a new run belongs to. */
        conversationId: string
        /** Set to edit a run, or to turn it on again with its stored fields; `fields` then holds what it says now. */
        editing?: { view: ScheduleView, fields: RunFields }
        onclose: () => void
        /** Called once after a save, before the card closes. */
        onsaved?: () => void
    }
    let { conversationId, editing, onclose, onsaved }: Props = $props()

    const uid = $props.id()
    type RepeatKind = RunRepeatInput['kind']
    const REPEAT_KINDS: RepeatKind[] = ['once', 'daily', 'weekdays', 'weekly']

    function pad(value: number): string {
        return String(value).padStart(2, '0')
    }

    function dateOf(at: Date): string {
        return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
    }

    /** A new run starts daily at the time one hour ahead on the local clock; an edit starts from what the run says now. */
    function startValues(): { text: string, time: string, kind: RepeatKind, date: string, days: number[] } {
        const ahead = new Date(Date.now() + 60 * 60 * 1000)
        const fallbackDate = dateOf(ahead)
        if (editing !== undefined) {
            const { text, h, m, repeat } = editing.fields
            return {
                text, time: `${pad(h)}:${pad(m)}`, kind: repeat.kind,
                date: repeat.kind === 'once' ? repeat.date : fallbackDate,
                days: repeat.kind === 'weekly' ? [...repeat.days] : [],
            }
        }
        return { text: '', time: `${pad(ahead.getHours())}:${pad(ahead.getMinutes())}`, kind: 'daily', date: fallbackDate, days: [] }
    }

    const start = startValues()
    let text = $state(start.text)
    let time = $state(start.time)
    let kind = $state<RepeatKind>(start.kind)
    let date = $state(start.date)
    let days = $state<number[]>(start.days)
    let error = $state('')
    let busy = $state(false)
    let runsWith = $state('')
    let limits = $state('')
    let maxSchedules = $state(0)
    let count = $derived([...text].length)

    // The preset line is what Save will store now, so it is read for a new run, an edit and Turn on again alike.
    $effect(() => {
        const id = conversationId
        let current = true
        void prepareRun(id).then((prepared) => {
            if (!current) {
                return
            }
            if (prepared.ok === false) {
                runsWith = ''
                limits = ''
                error = failureText(prepared)
                return
            }
            runsWith = language.scheduledRuns.runsWith(prepared.presetName)
            limits = language.scheduledRuns.limitsInForce(prepared.caps.replyTokens, prepared.caps.minutes)
            maxSchedules = prepared.caps.maxSchedules
        }).catch((caught) => {
            console.error('Scheduled runs: The card could not read the preset:', caught)
        })
        return () => { current = false }
    })

    function toggleDay(day: number): void {
        days = days.includes(day) ? days.filter((candidate) => candidate !== day) : [...days, day].sort((a, b) => a - b)
    }

    function repeatLabel(value: RepeatKind): string {
        switch (value) {
            case 'once': return language.scheduledRuns.repeatOnce
            case 'daily': return language.scheduledRuns.repeatDaily
            case 'weekdays': return language.scheduledRuns.repeatWeekdays
            case 'weekly': return language.scheduledRuns.repeatWeekly
        }
    }

    function repeatInput(): RunRepeatInput | null {
        switch (kind) {
            case 'once': return date === '' ? null : { kind: 'once', date }
            case 'weekly': return { kind: 'weekly', days: [...days].sort((a, b) => a - b) }
            case 'daily': return { kind: 'daily' }
            case 'weekdays': return { kind: 'weekdays' }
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
        busy = true
        error = ''
        try {
            const result = editing === undefined
                ? await createRun({ ...input, conversationId })
                : await editRun(editing.view, input)
            if (result.ok === false) {
                error = failureText(result, maxSchedules)
                return
            }
            alertToast(result.armed ? language.scheduledRuns.saved : language.scheduledRuns.savedNotArmed)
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
            bind:value={time}
        />
    </label>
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
                bind:value={date}
            />
        </label>
    {:else if kind === 'weekly'}
        <div class="flex flex-col gap-1">
            <span class="text-textcolor2">{language.scheduledRuns.cardDays}</span>
            <WeekStrip {days} onToggle={toggleDay} label={language.scheduledRuns.cardDays} />
        </div>
    {/if}
    {#if runsWith !== ''}
        <div class="flex flex-col text-textcolor2" data-testid="schedule-run-runs-with">
            <span>{runsWith}</span>
            <span>{limits}</span>
        </div>
    {/if}
    {#if error !== ''}
        <p id="{uid}-error" class="text-draculared" role="alert" data-testid="schedule-run-error">{error}</p>
    {/if}
    <div class="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy} onclick={() => { void save() }}>{language.scheduledRuns.cardSave}</Button>
        <Button className="min-h-11" styled="outlined" onclick={onclose}>{language.scheduledRuns.cardCancel}</Button>
    </div>
</div>
