<script lang="ts">
    import { onMount, untrack } from 'svelte'
    import { language } from 'src/lang'
    import { DBState } from 'src/ts/stores.svelte'
    import { appDateFormat, appIntlTag } from 'src/ts/appIntl.svelte'
    import { activityDayDate, ACTIVITY_MAX_WEEKS, buildActivityGrid, cellSizeFor, weeksThatFit } from 'src/ts/usage/activityGrid'

    interface Props {
        /** `compact` fits as many whole recent weeks as the width allows; `full` always draws a year and scrolls sideways. */
        variant: 'compact' | 'full'
    }

    let { variant }: Props = $props()

    const CELL = 11
    const GAP = 3
    // The ceiling the cells grow to once a year of weeks fits with room to spare, so a very wide window keeps a modest height.
    const MAX_CELL = 28
    // The weekday label column, in the same units as the cells.
    const GUTTER = 30
    // Columns drawn before the width is measured.
    const UNMEASURED_WEEKS = 20

    // The grid depends on `db.statics` through its reference only: the derived below reads the property, not the keys, so
    // an in-place write to the object (a save pass, a recorded request, any other statics key) re-runs nothing. The day
    // keys are read untracked, once per refresh: on mount, when the page comes back to the front, at the next local
    // midnight, and whenever the object itself is replaced (a clear, an import, a peer load).
    const staticsRef = $derived(DBState.db?.statics)
    let refresh = $state(0)
    let width = $state(0)
    let host: HTMLElement | null = $state(null)

    const availableWidth = $derived(width - GUTTER)
    const weekCount = $derived(variant === 'full' ? ACTIVITY_MAX_WEEKS : (width > 0 ? weeksThatFit(availableWidth, CELL, GAP) : UNMEASURED_WEEKS))
    // Past the width where a year of weeks fits at CELL, the cells grow square so the grid spans the host.
    const cell = $derived(variant === 'full' || width <= 0 ? CELL : cellSizeFor(availableWidth, CELL, GAP, MAX_CELL))
    const model = $derived.by(() => {
        void refresh
        const source = staticsRef
        const weeks = weekCount
        return untrack(() => buildActivityGrid(source, new Date(), weeks))
    })

    onMount(() => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const arm = () => {
            const now = new Date()
            const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
            timer = setTimeout(() => {
                refresh++
                arm()
            }, Math.max(1000, midnight.getTime() - now.getTime()))
        }
        const onVisible = () => {
            if (document.visibilityState === 'visible') refresh++
        }
        const onFocus = () => {
            refresh++
        }
        arm()
        document.addEventListener('visibilitychange', onVisible)
        window.addEventListener('focus', onFocus)
        return () => {
            if (timer !== undefined) clearTimeout(timer)
            document.removeEventListener('visibilitychange', onVisible)
            window.removeEventListener('focus', onFocus)
        }
    })

    // The compact grid fits its columns to the host's width. Where ResizeObserver exists the width is read from the
    // observer's callback, which runs after layout, so mounting never forces a synchronous layout of the page around
    // it, and the observer also covers window resizes. Without ResizeObserver the width is read at mount and on every
    // window resize.
    $effect(() => {
        const element = host
        if (variant !== 'compact' || !element) return
        const measure = () => {
            width = element.clientWidth
        }
        if (typeof ResizeObserver === 'function') {
            const observer = new ResizeObserver(measure)
            observer.observe(element)
            return () => observer.disconnect()
        }
        measure()
        window.addEventListener('resize', measure)
        return () => window.removeEventListener('resize', measure)
    })

    // The full grid opens on the newest weeks: the scroller starts at its right end, again when the column count changes.
    let scroller: HTMLElement | null = $state(null)
    $effect(() => {
        void model.weeks.length
        if (variant === 'full' && scroller) {
            scroller.scrollLeft = scroller.scrollWidth
        }
    })

    const MONTH_FORMAT = { month: 'short' } as const
    const WEEKDAY_FORMAT = { weekday: 'short' } as const
    const DAY_FORMAT = { year: 'numeric', month: 'short', day: 'numeric' } as const

    const count = (value: number): string => value.toLocaleString(appIntlTag())
    const dayLabel = (day: string): string => appDateFormat(DAY_FORMAT).format(activityDayDate(day))
    const monthLabel = (month: number | null): string => month === null ? '' : appDateFormat(MONTH_FORMAT).format(new Date(2000, month - 1, 1))
    // Sunday-first rows; Monday, Wednesday and Friday carry the labels.
    const weekdayLabel = (row: number): string => row % 2 === 1 ? appDateFormat(WEEKDAY_FORMAT).format(new Date(2000, 0, 2 + row)) : ''

    const empty = $derived(model.totalTokens === 0)
    const summary = $derived(empty
        ? language.usageStats.activityEmpty
        : language.usageStats.activitySummary(dayLabel(model.from), dayLabel(model.to), count(model.totalTokens), model.activeDays)
            + (model.busiest === null ? '' : ' ' + language.usageStats.activityBusiest(dayLabel(model.busiest.day), count(model.busiest.tokens))))

    // The tapped or hovered day; shown as text under the grid. It is not keyboard-focusable: the summary carries the same
    // facts for assistive technology.
    let picked = $state<string | null>(null)
    const pickedText = $derived.by(() => {
        if (picked === null) return null
        for (const column of model.weeks) {
            for (const cell of column) {
                if (cell !== null && cell.day === picked) {
                    return cell.tokens > 0
                        ? language.usageStats.activityDay(dayLabel(cell.day), count(cell.tokens))
                        : language.usageStats.activityNoDay(dayLabel(cell.day))
                }
            }
        }
        return null
    })

    function pick(event: PointerEvent): void {
        const target = event.target
        if (!(target instanceof Element)) return
        const day = target.closest('[data-day]')?.getAttribute('data-day')
        if (day !== undefined && day !== null) picked = day
    }
</script>

<div bind:this={host} class="activity" data-variant={variant}>
    <div class="body">
        <div class="weekdays" aria-hidden="true" style:--activity-cell="{cell}px" style:--activity-gap="{GAP}px" style:--activity-gutter="{GUTTER}px">
            <span class="month-spacer"></span>
            {#each { length: 7 } as _, row (row)}
                <span class="weekday">{weekdayLabel(row)}</span>
            {/each}
        </div>
        <div bind:this={scroller} class="scroller" class:scrolls={variant === 'full'}>
            <div
                class="plot"
                role="img"
                aria-label={summary}
                style:--activity-cell="{cell}px"
                style:--activity-gap="{GAP}px"
                style:--activity-weeks={model.weeks.length}
                onpointerdown={pick}
                onpointerover={(event) => { if (event.pointerType === 'mouse') pick(event) }}
            >
                <div class="months" aria-hidden="true">
                    {#each model.monthStarts as month, column (column)}
                        <span class="month" style:grid-column={column + 1}>{monthLabel(month)}</span>
                    {/each}
                </div>
                <div class="cells" aria-hidden="true">
                    {#each model.weeks as column, columnIndex (columnIndex)}
                        {#each column as cell, row (row)}
                            {#if cell === null}
                                <span class="cell" data-level="none" style:grid-column={columnIndex + 1} style:grid-row={row + 1}></span>
                            {:else}
                                <span class="cell" data-day={cell.day} data-level={cell.level} style:grid-column={columnIndex + 1} style:grid-row={row + 1}></span>
                            {/if}
                        {/each}
                    {/each}
                </div>
            </div>
        </div>
    </div>
    <div class="foot" aria-hidden="true">
        <p class="detail">{pickedText ?? (empty ? summary : language.usageStats.activityTotal(count(model.totalTokens), model.activeDays))}</p>
        <div class="legend">
            <span>{language.usageStats.activityLess}</span>
            {#each [0, 1, 2, 3, 4] as level (level)}
                <span class="cell" data-level={level}></span>
            {/each}
            <span>{language.usageStats.activityMore}</span>
        </div>
    </div>
</div>

<style>
    /* The ramp is the accent at rising strength over the scheme's own edge colour, so a pack that sets the accent
       (--nexus-accent-rgb) or the edge restyles the grid with it. */
    .activity {
        --activity-level-0: var(--nexus-edge);
        --activity-level-1: rgb(var(--nexus-accent-rgb) / 0.3);
        --activity-level-2: rgb(var(--nexus-accent-rgb) / 0.5);
        --activity-level-3: rgb(var(--nexus-accent-rgb) / 0.75);
        --activity-level-4: rgb(var(--nexus-accent-rgb) / 1);
        width: 100%;
        color: var(--nexus-text-secondary);
        font-size: 12px;
        line-height: 1.25;
    }

    .body {
        display: flex;
        align-items: flex-start;
    }

    .weekdays {
        flex: none;
        width: var(--activity-gutter);
        display: flex;
        flex-direction: column;
        gap: var(--activity-gap);
    }

    .month-spacer {
        height: 14px;
    }

    .weekday {
        height: var(--activity-cell);
        display: flex;
        align-items: center;
        font-size: 10px;
        white-space: nowrap;
    }

    .scroller {
        flex: 1 1 auto;
        min-width: 0;
    }

    .scroller.scrolls {
        overflow-x: auto;
        padding-bottom: 4px;
    }

    .plot {
        width: max-content;
        touch-action: manipulation;
    }

    .months,
    .cells {
        display: grid;
        grid-template-columns: repeat(var(--activity-weeks), var(--activity-cell));
        column-gap: var(--activity-gap);
    }

    .months {
        height: 14px;
        margin-bottom: var(--activity-gap);
    }

    .month {
        grid-row: 1;
        font-size: 10px;
        white-space: nowrap;
        overflow: visible;
    }

    .cells {
        grid-template-rows: repeat(7, var(--activity-cell));
        row-gap: var(--activity-gap);
    }

    .cell {
        display: block;
        width: var(--activity-cell, 11px);
        height: var(--activity-cell, 11px);
        border-radius: 2px;
        background: var(--activity-level-0);
    }

    .cell[data-level='none'] {
        background: transparent;
    }

    .cell[data-level='1'] { background: var(--activity-level-1); }
    .cell[data-level='2'] { background: var(--activity-level-2); }
    .cell[data-level='3'] { background: var(--activity-level-3); }
    .cell[data-level='4'] { background: var(--activity-level-4); }

    .foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 4px 12px;
        margin-top: 6px;
    }

    .detail {
        margin: 0;
        min-height: 1.25em;
    }

    .legend {
        display: flex;
        align-items: center;
        gap: 4px;
        margin-left: auto;
    }

    .legend .cell {
        --activity-cell: 11px;
    }

    @media (forced-colors: active) {
        .cell {
            background: Canvas;
            border: 1px solid CanvasText;
            box-sizing: border-box;
        }

        .cell[data-level='none'] {
            border-color: transparent;
        }

        .cell[data-level='1'],
        .cell[data-level='2'],
        .cell[data-level='3'],
        .cell[data-level='4'] {
            background: Highlight;
        }
    }
</style>
