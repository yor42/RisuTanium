<script lang="ts">
    import { weekdayLabel } from 'src/ts/process/utility/schedules/runCopy'

    interface Props {
        /** The selected days, Sunday is 0. */
        days: number[]
        /** Set to make the strip a toggle picker; without it the strip is a decoration of the row's own text. */
        onToggle?: (day: number) => void
        /** Names the picker group for assistive technology. */
        label?: string
    }
    let { days, onToggle, label = '' }: Props = $props()

    const week = [0, 1, 2, 3, 4, 5, 6]
</script>

{#if onToggle === undefined}
    <div class="flex gap-1" aria-hidden="true" data-testid="week-strip">
        {#each week as day (day)}
            <span
                class="flex h-6 w-6 items-center justify-center rounded-md border text-xs {days.includes(day) ? 'border-selected bg-selected text-textcolor' : 'border-darkborderc text-textcolor2'}"
                data-day={day}
                data-filled={days.includes(day) ? 'true' : 'false'}
            >{weekdayLabel(day, 'narrow')}</span>
        {/each}
    </div>
{:else}
    <div class="flex flex-wrap gap-1" role="group" aria-label={label !== '' ? label : undefined} data-testid="week-picker">
        {#each week as day (day)}
            <button
                type="button"
                class="flex min-h-11 min-w-11 items-center justify-center rounded-md border text-textcolor risu-focus-ring {days.includes(day) ? 'border-selected bg-selected' : 'border-darkborderc bg-darkbutton'}"
                aria-pressed={days.includes(day)}
                aria-label={weekdayLabel(day, 'long')}
                data-day={day}
                onclick={() => onToggle(day)}
            >{weekdayLabel(day, 'narrow')}</button>
        {/each}
    </div>
{/if}
