<script lang="ts">
    import { type loreBook } from "src/ts/storage/database.svelte";
    import { DBState } from 'src/ts/stores.svelte';
    import LoreBookData from "./LoreBookData.svelte";
    import { selectedCharID } from "src/ts/stores.svelte";
    import Sortable from 'sortablejs/modular/sortable.core.esm.js';
    import { onDestroy, onMount, tick, untrack } from "svelte";
    import { sleep, sortableOptions } from "src/ts/util";
    import { v4 } from "uuid";
    import { alertError } from "src/ts/alert";
    import { language } from "src/lang";
    import { getLoreBookSubtree } from "src/ts/process/lorebookFolders";
    import WindowedSegment from "src/lib/UI/Windowed/WindowedSegment.svelte";
    import { createWindowHost } from "src/ts/windowing/windowHost.svelte";
    import { domOrderOf, orderAfterDrop, remapHeights } from "src/ts/windowing/rowReorder";
    import { pruneHeights } from "src/ts/windowing/listWindow";

    let reinitializeSortable = false;

    interface Props {
        submenu?: number;
        externalLoreBooks?: loreBook[];
        showFolder?: string
    }

    let { submenu = 0, externalLoreBooks = null, showFolder = '' }: Props = $props();
    let stb: Sortable = null
    let ele: HTMLDivElement = $state()
    let sorted = $state(0)
    let idgroup = 'a' + v4() //make should it starts with alphabetic character
    
    // Only the rows near the view are mounted once a list is long; row keys are data indexes
    // into the whole lorebook array, so a drop is read as a data order from the DOM neighbours.
    const windowHost = createWindowHost({ root: () => ele ?? null })
    onDestroy(() => windowHost.dispose())
    const LORE_ROW_FALLBACK_PX = 48
    // Below this many rows every row is mounted, as the list did before it was windowed.
    const WINDOW_FROM_ROWS = 60
    // Measured row heights, keyed like the rows (data indexes). The map outlives the `{#key sorted}`
    // rebuild, so a new segment lays out from what was measured instead of from the fallback; a drop
    // that reorders carries each height with its entry before the data is written.
    const rowHeights = new Map<string, number>()

    // SortableJS recreation function
    const recreateStb = async () => {
        try {
            stb.destroy()
        } catch (error) {
            // Ignore destroy failure (may already be removed)
        }
        stb = null

        // Svelte reactivity trigger - force re-render {#key} block by changing sorted value
        sorted += 1
        await tick()
        await sleep(1)

        // syncDrag creates only when no instance is live and no detail is open, so an
        // open and close that happened during the wait cannot leave two instances
        try {
            syncDrag();
        } catch (error) {
            console.error('Failed to recreate sortable:', error);
        }
    }

    const idxOf = (child: Element): number | null => {
        const value = child.querySelector('[data-risu-idx]')?.getAttribute('data-risu-idx')
        const parsed = value === undefined || value === null ? NaN : parseInt(value)
        return Number.isNaN(parsed) ? null : parsed
    }

    // Where the dragged row stood before the drag; Svelte owns that position, not SortableJS.
    let dragOrigin: { parent: Node, next: Node | null } | null = null

    const createStb = () => {
        const list = ele?.querySelector(':scope > [data-window-list]')
        if(!list){
            return
        }
        stb = Sortable.create(list as HTMLElement, {
            ...sortableOptions,
            group: 'lorebook',        // Enable cross-container drag
            swapThreshold: 0.9,      // More sensitive drag response
            preventOnFilter: false, // Allow click events on filtered elements
            animation: 150, // Animation
            chosenClass: "risu-chosen-item", // Class for the item being dragged
            ghostClass: "risu-ghost-item",  // Class for the drop placeholder
            draggable: '[data-window-key]',
            // The row's `no-sort` class sits on the element inside the draggable wrapper
            onMove: (event) => !(event.related.firstElementChild?.classList.contains('no-sort')),
            onStart: (evt) => {
                dragOrigin = { parent: evt.item.parentNode, next: evt.item.nextSibling }
            },

            onEnd: async (evt) => {
                const origin = dragOrigin
                dragOrigin = null

                // Basic condition check
                if (!evt.from || !evt.to) {
                    alertError(language.errors.dragEndpointNull);
                    await recreateStb();
                    return;
                }

                // ===== Stage 1: Read the drop from the DOM, then revert SortableJS's DOM move =====
                // Svelte uses data-driven rendering, so the moved DOM must be put back before the data changes.
                // Row positions are data indexes (data-risu-idx), not child positions: a windowed list has spacers.
                const draggedIdx = idxOf(evt.item)
                const domOrder = domOrderOf(evt.to, idxOf)
                const sourceFolder = evt.from.getAttribute('data-show-folder') || '';
                const targetFolder = evt.to.getAttribute('data-show-folder') || '';

                if (origin && origin.parent && evt.item.parentNode !== origin.parent) {
                    if (origin.next && origin.next.parentNode === origin.parent) {
                        origin.parent.insertBefore(evt.item, origin.next);
                    } else {
                        origin.parent.appendChild(evt.item);
                    }
                }

                // ===== Stage 2: Identify current data array =====
                let currentArray: loreBook[];
                if (externalLoreBooks) {
                    // Use externally passed lorebook array
                    currentArray = externalLoreBooks;
                } else if (submenu === 1) {
                    // Use local chat lorebook
                    currentArray = DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].localLore;
                } else {
                    // Use character global lorebook (default)
                    currentArray = DBState.db.characters[$selectedCharID].globalLore;
                }

                if (draggedIdx === null || draggedIdx >= currentArray.length) {
                    await recreateStb();
                    return;
                }
                const movedItem = currentArray[draggedIdx];
                if (!movedItem) {
                    await recreateStb();
                    return;
                }

                // ===== Stage 3: Data order after the drop =====
                // An empty target list has no neighbour to place the row by: the order stays and only the folder changes.
                const order = orderAfterDrop(currentArray.length, draggedIdx, domOrder)
                    ?? currentArray.map((_, i) => i);
                const moveFolder = sourceFolder !== targetFolder;
                if (!moveFolder && order.every((v, i) => v === i)) {
                    // Cancel movement
                    await recreateStb();
                    return;
                }

                // ===== Stage 4: Array reconstruction and data application =====
                const updatedMovedItem = { ...movedItem }; // Copy item to move
                if (moveFolder) {
                    if (targetFolder) {
                        updatedMovedItem.folder = targetFolder;
                    } else {
                        delete updatedMovedItem.folder;
                    }
                }
                const newArray = order.map((i) => i === draggedIdx ? updatedMovedItem : currentArray[i]);

                // Reorganize entire array according to folder structure
                const sortedArray = [];
                const processedItems = new Set();
                
                // Maintain basic order while organizing folder structure only
                for (const item of newArray) {
                    if (processedItems.has(item)) continue;
                    
                    // Add current item first (whether folder or regular item)
                    sortedArray.push(item);
                    processedItems.add(item);
                    
                    // If current item is a folder, add items belonging to that folder immediately after
                    if (item.mode === 'folder') {
                        for (const subItem of newArray) {
                            if (processedItems.has(subItem)) continue;
                            if (subItem.folder === item.key) {
                                sortedArray.push(subItem);
                                processedItems.add(subItem);
                            }
                        }
                    }
                }
                
                // Assign final sorted array to newArray
                newArray.splice(0, newArray.length, ...sortedArray);

                // Heights follow their entries before the write: an external array is changed in place,
                // after which the old order is gone, and the rebuild below must find the new keys filled.
                remapHeights(rowHeights, currentArray, newArray, (item) => item === updatedMovedItem ? movedItem : item);

                // Apply final changed array to appropriate data store
                if (externalLoreBooks) {
                    // Arrays passed as props must be modified internally to reflect in parent
                    externalLoreBooks.splice(0, externalLoreBooks.length, ...newArray);
                } else if (submenu === 1) {
                    DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].localLore = newArray;
                } else {
                    DBState.db.characters[$selectedCharID].globalLore = newArray;
                }
                
                // ===== Stage 5: Force UI synchronization and SortableJS reinitialization =====
                await recreateStb()

            }
        })
    }


    onMount(createStb)

    let openedRefs = $state(new Set<loreBook>()) // Track both folders + lorebooks (for UI state)

    // Drag is enabled exactly when no non-folder ref is open in this list
    const detailOpen = () => {
        for (const ref of openedRefs) {
            if (ref.mode !== 'folder') return true
        }
        return false
    }
    const syncDrag = () => {
        if (detailOpen()) {
            if (stb) {
                try {
                    stb.destroy()
                } catch (error) {}
                stb = null
            }
        } else if (stb === null) {
            createStb()
        }
    }

    // Derived state to calculate number of open folders
    let openFolders = $derived(() => {
        let count = 0
        for (const ref of openedRefs) {
            if (ref && typeof ref === 'object' && 'mode' in ref && ref.mode === 'folder') {
                count++
            }
        }
        return count
    })
    
    const onOpen = (bookRef: loreBook) => {
        openedRefs.add(bookRef)
        openedRefs = new Set(openedRefs) // Trigger reactivity
        syncDrag()
    }
    const onClose = (bookRef: loreBook) => {
        openedRefs.delete(bookRef)
        openedRefs = new Set(openedRefs) // Trigger reactivity
        syncDrag()
    }

    // The array this list shows, whichever of the three owners it belongs to
    const lore = $derived.by((): loreBook[] => {
        if (externalLoreBooks) {
            return externalLoreBooks
        }
        const owner = DBState.db.characters[$selectedCharID]
        return (submenu === 1 ? owner?.chats[owner.chatPage]?.localLore : owner?.globalLore) ?? []
    })
    const isShown = (book: loreBook) => (!showFolder && !book.folder) || (showFolder === book.folder)
    const rowKeys = $derived(lore.flatMap((book, i) => isShown(book) ? [String(i)] : []))
    const lastVisibleItem = $derived(lore[Number(rowKeys[rowKeys.length - 1])])
    // An open row stays mounted, so its open state survives scrolling.
    const openRows = $derived(rowKeys.filter((key) => openedRefs.has(lore[Number(key)])))
    // The segment prunes only a map it owns; this one is bounded by the shown rows here.
    $effect(() => {
        const live = rowKeys
        untrack(() => pruneHeights(rowHeights, live))
    })

    const removeFromOwner = (target: loreBook) => {
        if (externalLoreBooks) {
            // The prop is not bindable, so the owner's array is changed in place
            const list = externalLoreBooks
            removeLore(target, list, (kept) => list.splice(0, list.length, ...kept))
            return
        }
        const owner = DBState.db.characters[$selectedCharID]
        if (submenu === 1) {
            const chat = owner?.chats[owner.chatPage]
            removeLore(target, chat?.localLore, (kept) => { chat.localLore = kept })
        } else {
            removeLore(target, owner?.globalLore, (kept) => { owner.globalLore = kept })
        }
    }

    // The one removal path for all three lists. `write` receives the kept entries; it is
    // never reached when the target is no longer in `lore`.
    const removeLore = (target: loreBook, lore: loreBook[] | undefined, write: (kept: loreBook[]) => void) => {
        if (!lore || lore.indexOf(target) === -1) return

        const removed = target.mode === 'folder' ? getLoreBookSubtree(lore, target) : new Set([target])
        const kept = lore.filter(item => !removed.has(item))

        for (const ref of removed) {
            openedRefs.delete(ref)
        }
        openedRefs = new Set(openedRefs) // Trigger reactivity
        syncDrag()

        write(kept)
    }

    // The list element differs between an empty list, a plain list and a windowed one, so the drag
    // is bound again when the kind changes; the live instance would sit on a removed element.
    const listKind = $derived(lore.length === 0 ? 'empty' : rowKeys.length > WINDOW_FROM_ROWS ? 'window' : 'plain')
    let boundKind = untrack(() => listKind)
    $effect(() => {
        const kind = listKind
        if (kind === boundKind) {
            return
        }
        boundKind = kind
        untrack(async () => {
            if (stb) {
                try {
                    stb.destroy()
                } catch (error) {}
                stb = null
            }
            await tick()
            syncDrag()
        })
    })

    onDestroy(() => {
        if(stb){
            try {
                stb.destroy()
            } catch (error) {  }
        }
    })
</script>

{#snippet row(key: string)}
    {@const i = Number(key)}
    {@const book = lore[i]}
    <LoreBookData idgroup={idgroup} bind:value={lore[i]} idx={i}
    isOpen={openedRefs.has(book)}
    openFolders={openFolders()}
    isLastInContainer={book === lastVisibleItem}
    onRemove={removeFromOwner}
    onOpen={() => onOpen(book)}
    onClose={() => onClose(book)}
    externalLoreBooks={lore} />
{/snippet}

{#key sorted}
    <div class="border-solid border-selected p-2 flex flex-col border-1 rounded-md" 
         bind:this={ele}>
        {#if lore.length === 0}
            <span class="text-textcolor2">{language.sidebarUi.noLorebook}</span>
        {:else if listKind === 'window'}
            <WindowedSegment host={windowHost} keys={rowKeys} height={{ fallback: LORE_ROW_FALLBACK_PX, heights: rowHeights }} pinned={openRows} class="flex flex-col" data-window-list data-show-folder={showFolder || ''}>
                {#snippet item(key)}
                    {@render row(key)}
                {/snippet}
            </WindowedSegment>
        {:else}
            <div class="flex flex-col" data-window-list data-show-folder={showFolder || ''}>
                {#each rowKeys as key (key)}
                    <div class="flow-root" data-window-key={key}>
                        {@render row(key)}
                    </div>
                {/each}
            </div>
        {/if}
    </div>
{/key}
