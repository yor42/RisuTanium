<script lang="ts">
    import { language } from 'src/lang'
    import { alertToast } from 'src/ts/alert'
    import { confirmReminderCard, type CardRef, type CardValues } from 'src/ts/process/utility/schedules/remindCardCommands'
    import { askAboutBattery } from 'src/ts/process/utility/schedules/batteryNotice'
    import { createRemind, editRemind } from 'src/ts/process/utility/schedules/remindCommands'
    import { cardFailureText, failureText } from 'src/ts/process/utility/schedules/remindCopy'
    import type { RemindFields } from 'src/ts/process/utility/schedules/remindRule'
    import type { ScheduleView } from 'src/ts/process/utility/schedules/scheduleList'
    import Button from '../UI/GUI/Button.svelte'

    interface Props {
        /** The saved Utility or Hybrid conversation a new reminder belongs to. */
        conversationId: string
        /** Set to edit this reminder instead of creating one; `fields` then holds what it says now. */
        editing?: { view: ScheduleView, fields: RemindFields }
        /** Set to confirm a reminder card with these values: Save is the card's Confirm with what the person edited. */
        card?: { ref: CardRef, values: CardValues }
        onclose: () => void
        /** Called once after a save, before the editor closes. */
        onsaved?: () => void
    }
    let { conversationId, editing, card, onclose, onsaved }: Props = $props()

    const uid = $props.id()

    /** What a save says. One the server did not confirm says that first, since it may not be sent. */
    function savedText(saved: { duplicate: boolean, notSent?: boolean }): string {
        if (saved.notSent) {
            return language.reminders.savedNotSent
        }
        return saved.duplicate ? language.reminders.duplicateNote : language.reminders.saved
    }

    function pad(value: number): string {
        return String(value).padStart(2, '0')
    }

    /** A new reminder starts one hour ahead, on the local clock. */
    function startValues(): { text: string, date: string, time: string } {
        const prefill = card?.values ?? editing?.fields
        if (prefill !== undefined) {
            const { text, date, h, m } = prefill
            return { text, date, time: `${pad(h)}:${pad(m)}` }
        }
        const ahead = new Date(Date.now() + 60 * 60 * 1000)
        return { text: '', date: `${ahead.getFullYear()}-${pad(ahead.getMonth() + 1)}-${pad(ahead.getDate())}`, time: `${pad(ahead.getHours())}:${pad(ahead.getMinutes())}` }
    }

    const start = startValues()
    let text = $state(start.text)
    let date = $state(start.date)
    let time = $state(start.time)
    let error = $state('')
    let busy = $state(false)

    async function save(): Promise<void> {
        if (busy) {
            return
        }
        const match = /^(\d{2}):(\d{2})$/.exec(time)
        if (match === null || date === '') {
            error = language.reminders.failInvalidTime
            return
        }
        const input = { text, date, h: Number(match[1]), m: Number(match[2]) }
        busy = true
        error = ''
        try {
            if (card !== undefined) {
                const confirmed = await confirmReminderCard(card.ref, input)
                if (confirmed.ok === false) {
                    error = cardFailureText(confirmed)
                    return
                }
                alertToast(savedText(confirmed))
                onsaved?.()
                onclose()
                void askAboutBattery()
                return
            }
            const result = editing === undefined
                ? await createRemind({ ...input, conversationId })
                : await editRemind(editing.view, input)
            if (result.ok === false) {
                error = failureText(result)
                return
            }
            alertToast(savedText(result))
            onsaved?.()
            onclose()
            void askAboutBattery()
        } catch (caught) {
            console.error('Reminders: The editor could not save:', caught)
            error = language.reminders.failGeneric
        } finally {
            busy = false
        }
    }
</script>

<div
    class="flex flex-col gap-3 rounded-md border border-darkborderc bg-darkbg p-3 text-textcolor"
    role="group"
    aria-labelledby="{uid}-title"
    data-testid="reminder-editor"
>
    <h3 id="{uid}-title" class="text-lg font-semibold">{editing === undefined && card === undefined ? language.reminders.editorTitle : language.reminders.editorEditTitle}</h3>
    <label class="flex flex-col gap-1">
        <span class="text-textcolor2">{language.reminders.editorText}</span>
        <textarea
            class="min-h-20 w-full resize-y rounded-md border border-darkborderc bg-transparent px-3 py-2 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
            data-testid="reminder-text"
            aria-describedby={error !== '' ? `${uid}-error` : undefined}
            bind:value={text}
        ></textarea>
    </label>
    <div class="flex flex-wrap gap-3">
        <label class="flex min-w-40 flex-col gap-1">
            <span class="text-textcolor2">{language.reminders.editorDate}</span>
            <input
                type="date"
                class="min-h-11 rounded-md border border-darkborderc bg-transparent px-3 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                data-testid="reminder-date"
                bind:value={date}
            />
        </label>
        <label class="flex min-w-32 flex-col gap-1">
            <span class="text-textcolor2">{language.reminders.editorTime}</span>
            <input
                type="time"
                class="min-h-11 rounded-md border border-darkborderc bg-transparent px-3 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring"
                data-testid="reminder-time"
                bind:value={time}
            />
        </label>
    </div>
    {#if error !== ''}
        <p id="{uid}-error" class="text-draculared" role="alert" data-testid="reminder-error">{error}</p>
    {/if}
    <div class="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={busy} onclick={() => { void save() }}>{language.reminders.editorSave}</Button>
        <Button className="min-h-11" styled="outlined" onclick={onclose}>{language.reminders.editorCancel}</Button>
    </div>
</div>
