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
    <!-- One row of seven equal columns at any width, so the week always reads as one line: the cards that hold the picker
         leave less than seven 44 px squares at 360 CSS px. Each toggle keeps its 44 px height and shares the row's width,
         up to a 44 px square on a wider card. -->
    <div class="grid w-full max-w-[20.75rem] grid-cols-7 gap-1" role="group" aria-label={label !== '' ? label : undefined} data-testid="week-picker">
        {#each week as day (day)}
            <button
                type="button"
                class="flex min-h-11 min-w-0 items-center justify-center rounded-md border text-textcolor risu-focus-ring {days.includes(day) ? 'border-selected bg-selected' : 'border-darkborderc bg-darkbutton'}"
                aria-pressed={days.includes(day)}
                aria-label={weekdayLabel(day, 'long')}
                data-day={day}
                onclick={() => onToggle(day)}
            >{weekdayLabel(day, 'narrow')}</button>
        {/each}
    </div>
{/if}
