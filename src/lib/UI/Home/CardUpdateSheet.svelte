<script lang="ts">
    import { onMount } from 'svelte'
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import { getCharImage } from 'src/ts/characters'
    import type { CardCarriage, CardUpdateSectionId, CardUpdateSummary } from 'src/ts/cardUpdate'

    // The preview before a card file replaces parts of an installed character. Everything shown is plain data computed once
    // by the flow; card text is only ever rendered as text. The sheet knows nothing about the live character.
    interface Props {
        targetName: string
        incomingName: string
        summary: CardUpdateSummary
        carriage: CardCarriage
        oldImage: string
        newImage: string
        postHistoryIgnored: boolean
        onupdate: (sections: CardUpdateSectionId[]) => void
        oncancel: () => void
    }

    let { targetName, incomingName, summary, carriage, oldImage, newImage, postHistoryIgnored, onupdate, oncancel }: Props = $props()

    // Only the user's own toggles are held; an untouched section follows its default (offered and changed).
    let overrides = $state<Partial<Record<CardUpdateSectionId, boolean>>>({})
    let oldSrc = $state<string | null>(null)
    let newSrc = $state<string | null>(null)
    let cancelButton = $state<HTMLButtonElement | undefined>()

    const rows = $derived(summary.sections.map((section) => ({
        ...section,
        ticked: section.offered && (overrides[section.id] ?? section.changed),
    })))
    const canUpdate = $derived(rows.some((row) => row.ticked && row.changed))

    function labelOf(id: CardUpdateSectionId): string {
        switch (id) {
            case 'name': return language.cardUpdate.sectionName
            case 'core': return language.cardUpdate.sectionCore
            case 'prompts': return language.cardUpdate.sectionPrompts
            case 'greetings': return language.cardUpdate.sectionGreetings
            case 'examples': return language.cardUpdate.sectionExamples
            case 'creator': return language.cardUpdate.sectionCreator
            case 'lore': return language.cardUpdate.sectionLore
            case 'regex': return language.cardUpdate.sectionRegex
            case 'triggers': return language.cardUpdate.sectionTriggers
            case 'look': return language.cardUpdate.sectionLook
            case 'advanced': return language.cardUpdate.sectionAdvanced
        }
    }

    function versionText(version: string | null): string {
        return version ? version : language.cardUpdate.noVersion
    }

    async function load(location: string): Promise<string | null> {
        if (location === '') return null
        try {
            return await getCharImage(location, 'plain')
        } catch (error) {
            console.error(error)
            return null
        }
    }

    onMount(() => {
        cancelButton?.focus({ preventScroll: true })
        let alive = true
        void load(oldImage).then((src) => { if (alive) oldSrc = src })
        void load(newImage).then((src) => { if (alive) newSrc = src })
        return () => { alive = false }
    })

    function update(): void {
        if (!canUpdate) return
        onupdate(rows.filter((row) => row.ticked).map((row) => row.id))
    }

    function onkeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.stopPropagation()
            oncancel()
        }
    }

    const buttonClass = 'min-h-11 rounded-md border border-darkborderc px-3 hover:bg-selected cursor-pointer disabled:cursor-default disabled:opacity-50'
</script>

<svelte:window {onkeydown} />

<div data-part="card-update-layer" class="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center">
    <div role="dialog" aria-modal="true" aria-labelledby="card-update-title" data-part="card-update-sheet" class="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-md border border-darkborderc bg-darkbg text-textcolor">
        <div data-part="card-update-body" class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <h2 id="card-update-title" class="text-lg font-bold">{language.cardUpdate.sheetTitle}</h2>
        <p class="text-sm text-textcolor2">{language.cardUpdate.sheetIntro}</p>

        <div data-part="card-update-names" class="grid grid-cols-2 gap-2 text-sm">
            <div class="min-w-0">
                <div class="text-textcolor2">{language.cardUpdate.currentLabel}</div>
                <div data-part="card-update-name-old" class="break-words font-bold">{targetName}</div>
            </div>
            <div class="min-w-0">
                <div class="text-textcolor2">{language.cardUpdate.fileLabel}</div>
                <div data-part="card-update-name-new" class="break-words font-bold">{incomingName}</div>
            </div>
        </div>
        {#if summary.nameMismatch}
            <p role="status" data-part="card-update-name-mismatch" class="text-sm text-draculared">{language.cardUpdate.nameMismatch}</p>
        {/if}
        {#if summary.versionOld !== null && summary.versionNew !== null}
            <p data-part="card-update-version" class="text-sm text-textcolor2">{fillLang(language.cardUpdate.versionLine, { old: versionText(summary.versionOld), new: versionText(summary.versionNew) })}</p>
        {/if}

        {#if oldSrc || newSrc}
            <div data-part="card-update-pictures" class="flex gap-3">
                {#if oldSrc}
                    <figure class="flex flex-col items-center gap-1 text-xs text-textcolor2">
                        <img data-part="card-update-image-old" src={oldSrc} alt={language.cardUpdate.currentPicture} class="h-20 w-20 rounded-md object-cover" />
                        <figcaption>{language.cardUpdate.currentPicture}</figcaption>
                    </figure>
                {/if}
                {#if newSrc}
                    <figure class="flex flex-col items-center gap-1 text-xs text-textcolor2">
                        <img data-part="card-update-image-new" src={newSrc} alt={language.cardUpdate.newPicture} class="h-20 w-20 rounded-md object-cover" />
                        <figcaption>{language.cardUpdate.newPicture}</figcaption>
                    </figure>
                {/if}
            </div>
        {/if}

        {#if summary.greetingsChanged}
            <p role="status" data-part="card-update-greetings-warning" class="rounded-md border border-draculared p-2 text-sm text-draculared">{language.cardUpdate.greetingsWarning}</p>
        {/if}

        <ul data-part="card-update-sections" class="flex flex-col gap-1">
            {#each rows as row (row.id)}
                <li data-part="card-update-section" data-section={row.id} class="flex flex-col rounded-md border border-darkborderc p-2" class:opacity-60={!row.offered}>
                    <label class="flex min-h-11 items-center gap-2">
                        <input type="checkbox" class="size-6 shrink-0" data-part="card-update-section-check" checked={row.ticked} disabled={!row.offered} onchange={(event) => { overrides[row.id] = event.currentTarget.checked }} />
                        <span class="flex-1">{labelOf(row.id)}</span>
                        {#if row.offered}
                            <span data-part="card-update-section-count" class="text-sm text-textcolor2">{row.changed ? language.cardUpdate.changedCount(row.entryCount) : language.cardUpdate.unchanged}</span>
                        {/if}
                    </label>
                    {#if !row.offered}
                        <span data-part="card-update-section-reason" class="text-sm text-textcolor2">{row.reason === 'format' ? language.cardUpdate.disabledFormat : language.cardUpdate.disabledNoRisuSettings}</span>
                    {:else}
                        {#if row.removeCount > 0}
                            <span data-part="card-update-section-remove" class="text-sm text-draculared">{language.cardUpdate.willRemove(row.removeCount)}</span>
                        {/if}
                        {#if row.flag}
                            <span data-part="card-update-section-flag" class="text-sm text-textcolor2">{language.cardUpdate.flagNote}</span>
                        {/if}
                    {/if}
                </li>
            {/each}
        </ul>

        {#if carriage.module}
            <p data-part="card-update-module-note" class="text-sm text-textcolor2">{language.cardUpdate.moduleNote}</p>
        {/if}
        {#if carriage.format === 'old' && postHistoryIgnored}
            <p data-part="card-update-posthistory-note" class="text-sm text-textcolor2">{language.cardUpdate.postHistoryNote}</p>
        {/if}

        {#if !summary.sections.some((section) => section.offered && section.changed)}
            <p role="status" data-part="card-update-nothing-new" class="text-sm text-textcolor2">{language.cardUpdate.nothingNew}</p>
        {/if}
        </div>

        <div data-part="card-update-actions" class="flex shrink-0 justify-end gap-2 border-t border-darkborderc p-3">
            <button bind:this={cancelButton} type="button" data-part="card-update-cancel" class={buttonClass} onclick={oncancel}>{language.cancel}</button>
            <button type="button" data-part="card-update-apply" class="{buttonClass} bg-selected" disabled={!canUpdate} onclick={update}>{language.cardUpdate.update}</button>
        </div>
    </div>
</div>
