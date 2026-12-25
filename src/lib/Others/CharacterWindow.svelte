<script lang="ts">
    import { flushSync, onDestroy, untrack, type Snippet } from "svelte";
    import { afterFlush } from "../../ts/afterFlush";
    import { buildSlices, computeWindow } from "../SideBars/railWindow";
    import { UNMEASURED_VIEWPORT_PX, WINDOW_MIN_OVERSCAN_ROWS, WINDOW_OVERSCAN_VIEWPORTS } from "../SideBars/railConstants";
    import { anchorAt, buildRowLayout, cardAnchorAt, gridColumns, GRID_SMALL, heightDeltaAbove, scrollTopFor, scrollTopForCard, type CardAnchor, type CharRow, type GridMetrics, type ScrollAnchor } from "./charListRows";
    import type { GridGeometry } from "./gridTarget";
    import { createFocusSettle } from "../../ts/focusSettle";

    interface Props {
        // With a function, the rows are built from the column count of the container (grid layout only):
        // nothing is built until the container has reported a width.
        rows: readonly CharRow[] | ((columns: number) => readonly CharRow[]);
        // A list row is one `listitem`. A grid row holds several cards, each its own `listitem`,
        // and the number of columns follows the container's width.
        layout?: "list" | "grid";
        // Height of a row that has not been measured yet.
        fallbackHeight: number;
        // The tile size the grid's column count and hit tests are computed for (grid layout only).
        metrics?: GridMetrics;
        // Measured row heights by row key. The owner may keep the map alive across
        // this component's life (a saved scroll anchor only works against the
        // heights it was taken with); this component is its only writer.
        heights?: Map<string, number>;
        // A change scrolls to the top. The first value never does.
        resetToken?: string | number;
        // Scrolled to once, when the component is created.
        initialAnchor?: ScrollAnchor | null;
        // Applied to every row's wrapper, which is the measured box: spacing
        // between rows belongs here (padding), not on the card, because margins
        // are not part of a measured border box.
        rowClass?: string;
        class?: string;
        // Called with the scroll container when it is created; the returned function runs when it goes away.
        // The owner binds its own listeners to the real scroller through it.
        attach?: (node: HTMLDivElement) => (() => void) | void;
        // `visible` answers, when it is called, whether the card's row meets the viewport (the overscan is not
        // part of it). It reads the live scroll state without subscribing to it, so a caller may call it
        // anywhere, from an effect too, and a card is never re-rendered because it changed.
        // `tabStop` says whether the card's controls belong in the Tab order: a grid is one Tab stop, so it is
        // true for one card only and the owner gives every other card's controls tabindex -1. A list card always gets true.
        card: Snippet<[cardKey: string, position: number, visible: () => boolean, tabStop: boolean]>;
    }

    let { rows: rowsProp, layout: variant = "list", fallbackHeight, metrics = GRID_SMALL, heights = new Map<string, number>(), resetToken, initialAnchor = null, rowClass = "", class: className = "", attach, card }: Props = $props();

    //#region geometry

    // Grid layout: the width the tiles can use and the pixel size of 1 rem, as the container last reported them;
    // 0 width until the first report. The column count is the only thing the rows depend on, so a width change
    // that keeps the count rebuilds nothing.
    let contentWidth = $state(0);
    let remPx = $state(16);
    const columns = $derived(variant === "grid" && contentWidth > 0 ? gridColumns(contentWidth, remPx, metrics) : 0);
    const noRows: readonly CharRow[] = [];
    const rows = $derived.by(() => {
        if (typeof rowsProp !== "function") {
            return rowsProp;
        }
        return variant === "grid" && columns === 0 ? noRows : rowsProp(columns);
    });
    // The position of each card among all cards, for the grid's per-card aria.
    const cardOrdinal = $derived.by(() => {
        const ordinals = new Map<string, number>();
        for (const row of rows) {
            for (const cardKey of row.cards) {
                ordinals.set(cardKey, ordinals.size);
            }
        }
        return ordinals;
    });

    let measureTick = $state(0);
    const layout = $derived.by(() => {
        void measureTick;
        return buildRowLayout(rows, heights, fallbackHeight);
    });
    const rowByKey = $derived(new Map(rows.map((row) => [row.key, row])));
    const rowByCard = $derived(new Map(rows.flatMap((row) => row.cards.map((cardKey) => [cardKey, row] as const))));

    // A measurement outlives the row's element, so a row that is scrolled out and back
    // keeps its height and the offsets above it never move again. It is dropped with its row.
    $effect(() => {
        const live = new Set(rows.map((row) => row.key));
        untrack(() => {
            for (const key of Array.from(heights.keys())) {
                if (!live.has(key)) {
                    heights.delete(key);
                }
            }
        });
    });

    //#endregion

    //#region window

    let scroller: HTMLDivElement;
    // The scroll position and height the window is computed from. They are written from
    // the container's own values only: on a scroll (one read per frame), on a size report
    // and when a height correction moves the container.
    let viewScrollTop = $state(0);
    // The last non-zero height the container reported; 0 until it has reported one.
    let viewportH = $state(0);
    const windowViewport = $derived(
        viewportH > 0 ? viewportH : typeof window !== "undefined" && window.innerHeight > 0 ? window.innerHeight : UNMEASURED_VIEWPORT_PX,
    );
    const overscanPx = $derived(Math.max(WINDOW_OVERSCAN_VIEWPORTS * windowViewport, WINDOW_MIN_OVERSCAN_ROWS * fallbackHeight));

    // The row holding focus stays mounted wherever the window is, so scrolling never destroys the
    // element a keyboard user is on.
    let focusedCard: string | null = $state(null);
    // Grid layout: the card Tab enters the grid at. It is the card that last held focus; once that card has left
    // the list, the card now at its place; before any focus, and after a reset while focus is outside the grid, the first
    // card. Its row stays mounted without focus too: a Tab stop that is not in the DOM would leave the grid out of the Tab order.
    let lastFocused: { card: string, place: number } | null = $state.raw(null);
    const tabStopCard = $derived.by(() => {
        if (variant !== "grid") {
            return null;
        }
        if (lastFocused !== null && cardOrdinal.has(lastFocused.card)) {
            return lastFocused.card;
        }
        const cards = Array.from(cardOrdinal.keys());
        return cards[Math.min(lastFocused?.place ?? 0, cards.length - 1)] ?? null;
    });
    const pinnedKeys = $derived.by(() => {
        const keys = new Set<string>();
        for (const cardKey of [focusedCard, tabStopCard]) {
            const row = cardKey === null ? undefined : rowByCard.get(cardKey);
            if (row) {
                keys.add(row.key);
            }
        }
        return Array.from(keys);
    });
    const mountedWindow = $derived(computeWindow(layout, viewScrollTop, windowViewport, overscanPx, pinnedKeys));
    const slices = $derived(buildSlices(layout, mountedWindow));

    // Whether the row of `cardKey` meets [scroll top, scroll top + viewport) right now, from the cached scroll
    // position the window itself is computed from. A card that is not listed (any more) is not visible.
    function isCardVisible(cardKey: string): boolean {
        return untrack(() => {
            const row = rowByCard.get(cardKey);
            const index = row ? layout.indexByKey.get(row.key) : undefined;
            if (index === undefined) {
                return false;
            }
            const top = layout.offsets[index];
            return top + layout.heights[index] > viewScrollTop && top < viewScrollTop + windowViewport;
        });
    }

    // `remeasure` reads the size of 1 rem again (on a size report of the container, not on every scroll
    // frame); `deferColumns` leaves a change of the column count to the next frame (inside an observer
    // delivery the rows must not be re-created).
    function readViewport(el: HTMLElement, remeasure = false, deferColumns = false) {
        viewScrollTop = el.scrollTop;
        if (el.clientHeight > 0) {
            viewportH = el.clientHeight;
        }
        if (variant === "grid") {
            applyWidth(el, remeasure, deferColumns);
        }
    }

    function readContentWidth(el: HTMLElement): number {
        const style = getComputedStyle(el);
        return el.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    }

    // The size 1 rem is drawn at, from a rendered length: the computed root font size can disagree with it
    // (a WebView with a system font scale reports the scaled size and still lays 1 rem out at 16 px). The
    // computed size is only the fallback for a document that draws nothing.
    function measureRemPx(): number {
        const probe = document.createElement("div");
        probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;width:1rem;height:0;padding:0;border:0;";
        document.body.appendChild(probe);
        const drawn = probe.getBoundingClientRect().width;
        probe.remove();
        if (drawn > 0) {
            return drawn;
        }
        const size = parseFloat(getComputedStyle(document.documentElement).fontSize);
        return size > 0 ? size : 16;
    }

    let measuredRemPx = 0;
    let columnsFrame: number | null = null;
    // The card at the top before the first of a run of column changes, kept until the reader scrolls: a
    // round trip of column counts then returns to the same card instead of drifting by a row each time.
    let stickyAnchor: CardAnchor | null = null;
    let stickyTop = 0;

    // A width that keeps the column count changes nothing the rows depend on. A new count re-creates the rows, so
    // in one step: the first card on screen is noted, the new rows are drawn (their spacers give the container the
    // height the new position needs) and the container is moved to the row that now holds that card. The focused
    // card is pinned across the change and focused again if the change removed its element; the focus report of the
    // removal is settled after that, from where focus is by then. A zero width (a hidden container) is ignored, as
    // a zero height is.
    function applyWidth(el: HTMLElement, remeasure: boolean, deferColumns: boolean) {
        const width = readContentWidth(el);
        if (width <= 0) {
            return;
        }
        if (remeasure || measuredRemPx === 0) {
            measuredRemPx = measureRemPx();
        }
        const rem = measuredRemPx;
        if (columns === 0 || gridColumns(width, rem, metrics) === columns) {
            contentWidth = width;
            remPx = rem;
            return;
        }
        if (deferColumns) {
            if (columnsFrame === null) {
                columnsFrame = requestAnimationFrame(() => {
                    columnsFrame = null;
                    if (el.isConnected) {
                        applyWidth(el, false, false);
                    }
                });
            }
            return;
        }
        // The kept card counts only while the reader has not moved the container since it was written (a scroll
        // can land before its own frame has read it) and while the card is still listed.
        if (stickyAnchor && (Math.abs(el.scrollTop - stickyTop) > 1 || !rowByCard.has(stickyAnchor.card))) {
            stickyAnchor = null;
        }
        const anchor = stickyAnchor ?? cardAnchorAt(layout, rowByKey, el.scrollTop);
        const active = document.activeElement;
        const holder = active instanceof Element && el.contains(active) ? active.closest("[data-charlist-key]") : null;
        const heldCard = holder?.getAttribute("data-charlist-key") ?? null;
        if (heldCard !== null) {
            focusedCard = heldCard;
        }
        contentWidth = width;
        remPx = rem;
        flushSync();
        if (anchor) {
            el.scrollTop = scrollTopForCard(layout, rowByCard, anchor);
            viewScrollTop = el.scrollTop;
            stickyAnchor = anchor;
            stickyTop = el.scrollTop;
            flushSync();
        }
        if (heldCard !== null) {
            const element = Array.from(el.querySelectorAll<HTMLElement>("[data-charlist-key]")).find((candidate) => candidate.getAttribute("data-charlist-key") === heldCard);
            if (!el.contains(document.activeElement) || document.activeElement === el) {
                element?.querySelector<HTMLElement>("button, a[href], input, select, textarea, [tabindex]:not([tabindex='-1'])")?.focus();
            }
        }
    }

    // The container clamps its scroll position when the content shrinks, and says so only
    // with a scroll event; the window follows the container, not the position it last read.
    // Only a shrinking total can clamp, so only then is the position read: the read runs after
    // the rows were written and forces a layout, which a change that keeps or grows the total
    // (a sort, a measured row) must not pay for.
    let settledTotal = untrack(() => layout.total);
    $effect(() => {
        const total = layout.total;
        untrack(() => {
            const shrank = total < settledTotal;
            settledTotal = total;
            if (shrank && scroller && scroller.scrollTop !== viewScrollTop) {
                viewScrollTop = scroller.scrollTop;
            }
        });
    });

    let lastResetToken = untrack(() => resetToken);
    $effect(() => {
        const token = resetToken;
        if (token === lastResetToken) {
            return;
        }
        lastResetToken = token;
        untrack(() => {
            if (focusedCard === null) {
                lastFocused = null;
            }
            if (scroller) {
                scroller.scrollTop = 0;
                viewScrollTop = 0;
                stickyAnchor = null;
            }
        });
    });

    /** The row at the top of the viewport; null when the list is empty. */
    export function getAnchor(): ScrollAnchor | null {
        return scroller ? anchorAt(layout, scroller.scrollTop) : null;
    }

    /** The rows, their layout and the measures a position inside them is resolved from (grid layout). */
    export function getGeometry(): GridGeometry {
        return { rows, layout, contentWidth, remPx, metrics };
    }

    //#endregion

    //#region measuring

    const measuredKeys = new WeakMap<Element, string>();
    // True from an observer delivery until the frame after it. A row that mounts meanwhile (the layout
    // change of that delivery mounts rows in a later microtask) is observed on the next frame.
    let delivering = false;
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((records) => {
        delivering = true;
        requestAnimationFrame(() => {
            delivering = false;
        });
        let rectMoved = false;
        const changes: Array<[string, number]> = [];
        for (const record of records) {
            if (record.target === scroller) {
                rectMoved = true;
                continue;
            }
            // A hidden or collapsed container reports zero sizes; the last good heights stay.
            if (scroller.clientHeight === 0) {
                continue;
            }
            const key = measuredKeys.get(record.target);
            if (key === undefined) {
                continue;
            }
            const height = record.borderBoxSize?.[0]?.blockSize ?? record.contentRect.height;
            if (height > 0 && heights.get(key) !== height && layout.indexByKey.has(key)) {
                changes.push([key, height]);
            }
        }
        if (changes.length > 0) {
            // A row above the viewport that changes height would move everything below it, so the
            // container is moved by the same amount before the new layout is drawn; the cached
            // position is updated in the same step so the window is computed from where the
            // container now is. The layout used for the sum is the one before the change.
            const delta = heightDeltaAbove(layout, scroller.scrollTop, changes);
            for (const [key, height] of changes) {
                heights.set(key, height);
            }
            if (delta !== 0) {
                scroller.scrollTop += delta;
                viewScrollTop = scroller.scrollTop;
                stickyTop = scroller.scrollTop;
            }
            measureTick++;
        }
        if (rectMoved) {
            // Also the report after a hidden container is shown again: the window follows the DOM.
            readViewport(scroller, true, true);
        }
    });

    // A row is observed at once, so its height is known in the frame it appears in. While an observer
    // delivery is in progress it waits for the next frame instead: a row that joins the observer at the
    // depth it is already delivering would report in the same frame, and the browser would raise a
    // "loop completed with undelivered notifications" error.
    function measure(node: HTMLElement, key: string) {
        measuredKeys.set(node, key);
        let frame: number | null = null;
        if (delivering) {
            frame = requestAnimationFrame(() => {
                frame = null;
                if (node.isConnected) {
                    resizeObserver?.observe(node);
                }
            });
        } else {
            resizeObserver?.observe(node);
        }
        return {
            destroy() {
                if (frame !== null) {
                    cancelAnimationFrame(frame);
                }
                resizeObserver?.unobserve(node);
                measuredKeys.delete(node);
            },
        };
    }

    //#endregion

    //#region focus

    // Focus moves while a keyed each-block moves a focused row, and Chromium fires focusout
    // synchronously inside that block effect, where writing state throws. The pin is
    // settled in a microtask (see createFocusSettle), from where focus actually is by then.
    function settleFocus() {
        if (!scroller?.isConnected) {
            return;
        }
        const active = document.activeElement;
        const holder = active instanceof Element && scroller.contains(active) ? active.closest("[data-charlist-key]") : null;
        const next = holder?.getAttribute("data-charlist-key") ?? null;
        if (next !== focusedCard) {
            focusedCard = next;
        }
        if (next !== null) {
            lastFocused = { card: next, place: cardOrdinal.get(next) ?? 0 };
        }
    }

    /**
     * Focuses the first button of a grid card, mounted or not, and scrolls its row into view by the shortest way.
     * The card becomes the Tab stop first, which mounts its row in the same step. A card that is not listed is ignored.
     */
    export function focusCard(cardKey: string): void {
        const place = cardOrdinal.get(cardKey);
        if (place === undefined) {
            return;
        }
        lastFocused = { card: cardKey, place };
        flushSync();
        const element = Array.from(scroller.querySelectorAll<HTMLElement>("[data-charlist-key]")).find((candidate) => candidate.getAttribute("data-charlist-key") === cardKey);
        element?.querySelector("button")?.focus({ preventScroll: true });
        element?.scrollIntoView({ block: "nearest" });
    }

    // A focused row that leaves the list (deleted, restored, filtered out) takes focus with
    // it; the container receives it so keyboard users are not thrown to the page.
    $effect(() => {
        const card = focusedCard;
        if (card === null || rowByCard.has(card)) {
            return;
        }
        untrack(() => {
            focusedCard = null;
        });
        void afterFlush().then(() => {
            const active = document.activeElement;
            if (scroller?.isConnected && (!active || active === document.body)) {
                scroller.focus();
            }
        });
    });

    //#endregion

    let viewFrame: number | null = null;

    function bindScroller(node: HTMLDivElement) {
        resizeObserver?.observe(node);
        if (initialAnchor) {
            node.scrollTop = scrollTopFor(layout, initialAnchor);
        }
        readViewport(node, true);
        const onScroll = () => {
            if (viewFrame === null) {
                viewFrame = requestAnimationFrame(() => {
                    viewFrame = null;
                    // A scroll the window did not write itself is the reader's: the anchored card is theirs now.
                    if (stickyAnchor && Math.abs(node.scrollTop - stickyTop) > 1) {
                        stickyAnchor = null;
                    }
                    readViewport(node);
                });
            }
        };
        node.addEventListener("scroll", onScroll);
        // One settle per scroller node: a later node never inherits a disposed one.
        const focusSettle = createFocusSettle(settleFocus);
        node.addEventListener("focusin", focusSettle.schedule);
        node.addEventListener("focusout", focusSettle.schedule);
        const detach = attach?.(node);
        return {
            destroy() {
                if (typeof detach === "function") {
                    detach();
                }
                node.removeEventListener("scroll", onScroll);
                node.removeEventListener("focusin", focusSettle.schedule);
                node.removeEventListener("focusout", focusSettle.schedule);
                focusSettle.dispose();
                if (viewFrame !== null) {
                    cancelAnimationFrame(viewFrame);
                    viewFrame = null;
                }
                if (columnsFrame !== null) {
                    cancelAnimationFrame(columnsFrame);
                    columnsFrame = null;
                }
                resizeObserver?.unobserve(node);
            },
        };
    }

    onDestroy(() => {
        resizeObserver?.disconnect();
    });
</script>

<!-- The container is the only scroller of the list. It does not anchor natively: the spacers would confuse it, and the height corrections above do the job. -->
<div
    bind:this={scroller}
    use:bindScroller
    role="list"
    tabindex="-1"
    class="overflow-y-auto outline-none {className}"
    style="overflow-anchor: none;{variant === 'grid' ? ' scrollbar-gutter: stable;' : ''}"
    data-charlist-total={layout.total}
>
    {#each slices as slice (slice.key)}
        {#if slice.kind === "spacer"}
            <div aria-hidden="true" data-charlist-spacer style:height="{slice.height}px" style:min-height="{slice.height}px"></div>
        {:else}
            {@const row = rowByKey.get(slice.key)}
            {#if row}
                {@const position = (layout.indexByKey.get(row.key) ?? 0) + 1}
                {#if variant === "grid"}
                    <div role="presentation" class={row.className ? `${rowClass} ${row.className}` : rowClass} data-charlist-row data-charlist-folder={row.folderId} use:measure={row.key}>
                        {#each row.cards as cardKey (cardKey)}
                            <div
                                role="listitem"
                                aria-setsize={cardOrdinal.size}
                                aria-posinset={(cardOrdinal.get(cardKey) ?? 0) + 1}
                                data-charlist-key={cardKey}
                            >
                                {@render card(cardKey, position, () => isCardVisible(cardKey), cardKey === tabStopCard)}
                            </div>
                        {/each}
                    </div>
                {:else}
                    <div
                        role="listitem"
                        class={rowClass}
                        aria-setsize={rows.length}
                        aria-posinset={position}
                        data-charlist-key={row.cards[0]}
                        use:measure={row.key}
                    >
                        {#each row.cards as cardKey (cardKey)}
                            {@render card(cardKey, position, () => isCardVisible(cardKey), true)}
                        {/each}
                    </div>
                {/if}
            {/if}
        {/if}
    {/each}
</div>
