<script lang="ts">
    import { language } from 'src/lang'
    import { alertToast } from 'src/ts/alert'
    import { resetRunCaps, saveRunCaps, type RunFailure, type RunStateRead } from 'src/ts/process/utility/schedules/runCommands'
    import { capInvalidText, capLabel, capRangeText, failureText, lateTimeText, minutesOffText } from 'src/ts/process/utility/schedules/runCopy'
    import { CAP_RANGES, capsOf, capValue, type ScheduleCaps } from 'src/ts/process/utility/schedules/scheduleLedger'
    import { isAndroidTransport } from 'src/ts/storage/tauriByteTransport'
    import Button from 'src/lib/UI/GUI/Button.svelte'

    interface Props {
        /** The state read the limits come from; a read that is not ok shows the defaults, read-only. */
        state: RunStateRead
        /** Called once after a save or a reset. */
        onsaved?: () => void
    }
    let { state: read, onsaved }: Props = $props()

    const uid = $props.id()
    const NAMES = Object.keys(CAP_RANGES) as (keyof ScheduleCaps)[]

    const caps = $derived(read.ok === true ? read.caps : capsOf(undefined))
    const capsShape = $derived(read.ok === true ? read.capsShape : 'absent')
    const readOnly = $derived(read.ok === false || capsShape === 'unreadable')

    let values = $state<Record<keyof ScheduleCaps, string>>(textsOf(capsOf(undefined)))
    let dirty = $state(false)
    let invalid = $state<(keyof ScheduleCaps)[]>([])
    let error = $state('')
    let busy = $state(false)

    function textsOf(source: ScheduleCaps): Record<keyof ScheduleCaps, string> {
        return {
            replyTokens: String(source.replyTokens), minutes: String(source.minutes), runsPerDay: String(source.runsPerDay),
            tokensPerDay: String(source.tokensPerDay), maxSchedules: String(source.maxSchedules),
            lateMinutes: String(source.lateMinutes),
        }
    }

    // The fields follow the stored limits until the person types: a refresh never replaces what is being edited.
    $effect(() => {
        const stored = textsOf(caps)
        if (!dirty) {
            values = stored
        }
    })

    function noteOf(name: keyof ScheduleCaps): string {
        if (read.ok === false) {
            return ''
        }
        const note = read.capNotes[name]
        return note === 'default' ? language.scheduledRuns.capStoredDefault : note === 'clamped' ? language.scheduledRuns.capStoredClamped : ''
    }

    /** The late-start time in the field, or the stored one while the field holds none that can be saved. */
    function lateShown(): number {
        const text = values.lateMinutes.trim()
        const typed = Number(text)
        return text !== '' && Number.isSafeInteger(typed) && capValue('lateMinutes', typed) === typed ? typed : caps.lateMinutes
    }

    /** What the late start means, with a time of an hour or more also in days and hours. */
    function lateNote(): string {
        const minutes = lateShown()
        const time = minutes >= 60 ? language.scheduledRuns.capLateTime(minutes, lateTimeText(minutes)) : ''
        return [time, language.scheduledRuns.capLateNote].filter((line) => line !== '').join(' ')
    }

    /** What turning this limit off means, while the field holds 0. */
    function offNoteOf(name: keyof ScheduleCaps): string {
        const text = values[name].trim()
        if (text === '' || Number(text) !== 0) {
            return ''
        }
        return name === 'minutes' ? minutesOffText(lateShown()) : name === 'replyTokens' ? language.scheduledRuns.capReplyTokensOff : ''
    }

    /** The lines under a field: what it takes, the note on a stored value, what 0 means and the bound Android sets. */
    function hintOf(name: keyof ScheduleCaps): string {
        const android = name === 'minutes' && isAndroidTransport() ? language.scheduledRuns.capMinutesAndroid : ''
        // With the limit off the summary is bound by the same length as the reply.
        const summary = name === 'replyTokens' && offNoteOf(name) === '' ? language.scheduledRuns.capReplyTokensSummary : ''
        const late = name === 'lateMinutes' ? lateNote() : ''
        return [capRangeText(CAP_RANGES[name].min), noteOf(name), offNoteOf(name), summary, android, late].filter((line) => line !== '').join(' ')
    }

    async function apply(action: () => Promise<{ ok: true } | RunFailure>): Promise<void> {
        if (busy) {
            return
        }
        busy = true
        error = ''
        invalid = []
        try {
            const result = await action()
            if (result.ok === false) {
                invalid = result.fields ?? []
                error = failureText(result)
                return
            }
            dirty = false
            values = textsOf(caps)
            alertToast(language.scheduledRuns.limitsSaved)
            onsaved?.()
        } catch (caught) {
            console.error('Scheduled runs: The limits could not be saved:', caught)
            error = language.scheduledRuns.failGeneric
        } finally {
            busy = false
        }
    }

    async function onSave(): Promise<void> {
        const next = {} as ScheduleCaps
        for (const name of NAMES) {
            const text = values[name].trim()
            // An empty field is not a number: it reaches the command as NaN and is refused there.
            next[name] = text === '' ? Number.NaN : Number(text)
        }
        await apply(() => saveRunCaps(next))
    }

    async function onReset(): Promise<void> {
        await apply(() => resetRunCaps())
    }
</script>

<details class="mb-4 rounded-md border border-darkborderc" data-testid="scheduled-runs-limits">
    <summary class="flex min-h-11 cursor-pointer items-center px-3 font-semibold risu-focus-ring">{language.scheduledRuns.limitsTitle}</summary>
    <div class="flex flex-col gap-3 p-3">
        {#if capsShape === 'unreadable'}
            <p class="text-textcolor2" data-testid="scheduled-runs-caps-unreadable">{language.scheduledRuns.capsUnreadableNote}</p>
        {/if}
        <p class="text-textcolor2" data-testid="scheduled-runs-limits-note">{language.scheduledRuns.limitsNote}</p>
        {#each NAMES as name (name)}
            {@const range = CAP_RANGES[name]}
            {@const refused = invalid.includes(name)}
            <div class="flex flex-col gap-1">
                <label class="text-textcolor" for="{uid}-{name}">{capLabel(name)}</label>
                <input
                    id="{uid}-{name}"
                    type="number"
                    inputmode="numeric"
                    step="1"
                    min="0"
                    class="min-h-11 rounded-md border border-darkborderc bg-transparent px-3 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                    data-testid="scheduled-runs-cap-{name}"
                    readonly={readOnly}
                    aria-invalid={refused ? 'true' : undefined}
                    aria-describedby="{uid}-{name}-hint{refused ? ` ${uid}-${name}-error` : ''}"
                    value={values[name]}
                    oninput={(event) => { values[name] = event.currentTarget.value; dirty = true }}
                />
                <p id="{uid}-{name}-hint" class="text-sm text-textcolor2">{hintOf(name)}</p>
                {#if refused}
                    <p id="{uid}-{name}-error" class="text-sm text-draculared" data-testid="scheduled-runs-cap-error-{name}">{capInvalidText(range.min)}</p>
                {/if}
            </div>
        {/each}
        {#if error !== ''}
            <p class="text-draculared" role="alert" data-testid="scheduled-runs-limits-error">{error}</p>
        {/if}
        {#if !readOnly}
            <div class="flex flex-wrap gap-2">
                <Button className="min-h-11" disabled={busy} onclick={() => { void onSave() }}>{language.scheduledRuns.limitsSave}</Button>
                <Button className="min-h-11" styled="outlined" disabled={busy} onclick={() => { void onReset() }}>{language.scheduledRuns.limitsReset}</Button>
            </div>
        {/if}
    </div>
</details>
