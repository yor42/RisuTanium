<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { language } from 'src/lang'
    import { defaultCardSourceDeps, readCardSource } from 'src/ts/manager/assistantCardSource'
    import { draftFromCharacter, findLibrarySource, librarySources, readLibrarySource, type FromCharacterDraft } from 'src/ts/manager/assistantFromCharacterDraft'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import AssistantImage from '../Utility/AssistantImage.svelte'

    interface Props {
        nav: AssistantNav
    }

    let { nav }: Props = $props()

    const text = language.utility.manager.fromCharacter
    const uid = $props.id()
    const PAGE = 30

    let query = $state('')
    let limit = $state(PAGE)
    // A card file is being read; the chooser itself holds nothing busy.
    let importing = $state(false)

    const sources = $derived(librarySources())
    const rows = $derived.by(() => {
        const needle = query.trim().toLowerCase()
        return sources
            .filter((slot) => needle === '' || (slot.name ?? '').toLowerCase().includes(needle))
            .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
    })
    const shown = $derived(rows.slice(0, limit))
    const nameOf = (name: string | undefined) => name || language.errors.coldStorageUnknownCharacterName
    const readingName = $derived.by(() => {
        const reading = nav.sourceReading
        return reading === null ? '' : nameOf(sources.find((slot) => slot.chaId === reading)?.name)
    })
    const held = $derived(nav.sourceReading !== null || importing)

    // A result is applied only while the step it was asked in is still the one shown.
    async function pick(chaId: string, entry: FromCharacterDraft['entry']): Promise<void> {
        if (nav.sourceReading !== null) {
            return
        }
        nav.sourceMessage = ''
        const slot = findLibrarySource(chaId)
        if (slot === undefined) {
            nav.sourceMessage = text.sourceGone
            return
        }
        const generation = nav.sourceGeneration
        nav.sourceReading = chaId
        try {
            const read = await readLibrarySource(slot)
            if (generation !== nav.sourceGeneration || nav.createStep !== 'source') {
                return
            }
            if (read.ok === false) {
                nav.sourceMessage = read.text
                return
            }
            nav.openPreview(draftFromCharacter(read.source, entry))
        }
        finally {
            if (generation === nav.sourceGeneration) {
                nav.sourceReading = null
            }
        }
    }

    async function importCard(): Promise<void> {
        if (held) {
            return
        }
        nav.sourceMessage = ''
        const generation = nav.sourceGeneration
        const chosen = await readCardSource({
            choose: defaultCardSourceDeps.choose,
            read: async (file) => {
                importing = true
                try {
                    return await defaultCardSourceDeps.read(file)
                }
                finally {
                    importing = false
                }
            },
        })
        if (chosen === null || generation !== nav.sourceGeneration || nav.createStep !== 'source') {
            return
        }
        nav.openPreview(draftFromCharacter(chosen, 'manager'))
    }

    // The request of a grid entry for one archived character: consumed once, and the step reads it like a pick.
    $effect(() => {
        const request = nav.autoPick
        if (request === null) {
            return
        }
        untrack(() => {
            nav.autoPick = null
            void pick(request.chaId, 'grid')
        })
    })

    // Leaving this step for another tab abandons a read still running: its result must not open a preview from a dead view.
    onDestroy(() => {
        nav.sourceGeneration++
        nav.sourceReading = null
    })

    const fieldClass = 'w-full rounded-md border border-darkborderc bg-transparent px-4 py-2 min-h-11 text-textcolor focus:border-borderc focus:outline-hidden risu-focus-ring'
    const rowClass = 'risu-focus-ring flex min-h-11 w-full items-center gap-3 rounded-md border border-darkborderc px-2 py-1 text-left text-textcolor hover:bg-darkbg disabled:cursor-not-allowed disabled:opacity-60'
</script>

<div class="flex flex-col gap-2 text-textcolor" data-testid="manager-assistant-source" data-part="manager-assistant-source">
    <h2 class="mb-2 text-xl font-bold" data-part="manager-assistant-create-title">{text.sourceHeading}</h2>

    <div class="flex flex-col items-start gap-1" data-part="manager-assistant-actions">
        <Button className="min-h-11" styled="outlined" disabled={held} onclick={importCard}>{text.importCard}</Button>
        <p class="text-sm text-textcolor2">{text.importCardHelp}</p>
    </div>

    <label class="mt-2 text-textcolor2" for="{uid}-search" data-part="manager-field-label">{text.sourceSearch}</label>
    <input id="{uid}-search" class={fieldClass} type="search" bind:value={query} oninput={() => { limit = PAGE }} data-testid="manager-assistant-source-search" data-part="manager-field" />

    <div role="status" data-testid="manager-assistant-source-status">
        {#if nav.sourceReading !== null}
            <p class="text-sm text-textcolor2">{text.sourceReading(readingName)}</p>
        {/if}
    </div>
    {#if nav.sourceMessage !== ''}
        <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-assistant-source-message" data-part="manager-alert">{nav.sourceMessage}</p>
    {/if}

    {#if sources.length === 0}
        <p class="text-sm text-textcolor2" data-testid="manager-assistant-source-empty" data-part="manager-assistant-source-empty">{text.sourceEmpty}</p>
    {:else if rows.length === 0}
        <p class="text-sm text-textcolor2" data-testid="manager-assistant-source-empty" data-part="manager-assistant-source-empty">{text.sourceNoMatch}</p>
    {:else}
        <ul class="flex flex-col gap-2" data-testid="manager-assistant-source-list" data-part="manager-assistant-source-list">
            {#each shown as slot (slot.chaId)}
                <li>
                    <button
                        type="button"
                        class={rowClass}
                        disabled={held && nav.sourceReading !== slot.chaId}
                        aria-busy={nav.sourceReading === slot.chaId ? 'true' : undefined}
                        data-testid="manager-assistant-source-row"
                        data-chaid={slot.chaId}
                        data-part="manager-assistant-source-row"
                        onclick={() => { void pick(slot.chaId, 'manager') }}
                    >
                        <span class="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-darkbg">
                            <AssistantImage imageKey={slot.image || null} mode="still" size={40} alt="" />
                        </span>
                        <span class="min-w-0 [overflow-wrap:anywhere]">{nameOf(slot.name)}</span>
                    </button>
                </li>
            {/each}
        </ul>
        {#if rows.length > shown.length}
            <div data-part="manager-assistant-actions">
                <Button className="min-h-11" styled="outlined" onclick={() => { limit += PAGE }}>{text.sourceShowMore(Math.min(PAGE, rows.length - shown.length))}</Button>
            </div>
        {/if}
    {/if}
</div>
