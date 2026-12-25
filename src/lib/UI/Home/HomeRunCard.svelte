<script lang="ts">
    import { language } from 'src/lang'
    import { isPlaceholder, type Conversation, type SavedConversation } from 'src/ts/process/utility/conversations/conversationModel'
    import { openUtilityScreen } from '../../Utility/hybridEntry'
    import { storedTitle } from './homeHybrid'

    type Engine = Pick<typeof import('src/ts/process/utility/utilityConversation.svelte'), 'utilityConversation' | 'stopUtility'>

    interface Props {
        saved: readonly SavedConversation[]
        /** The Home the card sits on: it shows only a run of the open conversation in this mode. */
        mode: 'utility' | 'hybrid'
        /** The title the run's conversation is shown under; the stored one when the Home gives none. */
        titleOf?: (conversation: Conversation) => string
    }

    let { saved, mode, titleOf = storedTitle }: Props = $props()

    const uid = $props.id()
    const titleId = `${uid}-home-run-title`

    // Loaded here, not imported: a static import would put the conversation engine in the closure of every Home suite and
    // of Home itself. A failed load leaves no card.
    let engine = $state.raw<Engine | null>(null)
    import('src/ts/process/utility/utilityConversation.svelte').then((loaded) => {
        engine = { utilityConversation: loaded.utilityConversation, stopUtility: loaded.stopUtility }
    }, () => {})

    // Only the open conversation in this Home's mode shows here; Compacting is checked before the run because a run id is set
    // while the conversation is summarized.
    const live = $derived(engine?.utilityConversation ?? null)
    const compacting = $derived(live?.compacting === true)
    const preparing = $derived(live?.preparing === true)
    const running = $derived(live !== null && live.runId !== null)
    const visible = $derived(live !== null && live.mode === mode && (running || preparing || compacting))
    const status = $derived(compacting ? language.utility.compacting : preparing ? language.homeUtilityRunPreparing : language.utility.live.working)
    // Steps are stale while preparing or compacting, so the step name shows only for a run in its tool loop.
    const step = $derived(live !== null && running && !compacting ? live.steps.at(-1)?.name ?? '' : '')
    const record = $derived(live === null ? undefined : saved.find((item) => !isPlaceholder(item) && item.id === live.conversationId))
    const title = $derived.by(() => {
        const shown = record !== undefined && !isPlaceholder(record) ? titleOf(record) : ''
        return shown !== '' ? shown : language.utility.history.untitled
    })

    const buttonClass = 'risu-focus-ring flex min-h-11 items-center gap-2 rounded-md border border-borderc/10 bg-darkbg px-4 py-2 text-textcolor hover:bg-selected/50'
</script>

{#if visible}
    <section data-part="home-run-card" data-testid="{mode}-home-run-card" aria-labelledby={titleId} class="flex flex-wrap items-center gap-[var(--home-space-4)]">
        <button type="button" data-testid="{mode}-home-run-open" class="{buttonClass} min-w-0 flex-1 flex-col items-start text-left" onclick={openUtilityScreen}>
            <span id={titleId} data-part="home-run-title" class="font-bold [overflow-wrap:anywhere]">{title}</span>
            <span data-part="home-run-status" role="status" class="text-[length:var(--home-text-sm)] text-[color:var(--home-ink-2)]">{status}</span>
            {#if step !== ''}
                <span data-part="home-run-meta" class="text-[length:var(--home-text-sm)] text-[color:var(--home-ink-3)] [overflow-wrap:anywhere]">{step}</span>
            {/if}
        </button>
        {#if running}
            <button type="button" data-part="home-run-stop" data-testid="{mode}-home-run-stop" aria-describedby={titleId} class={buttonClass} onclick={() => engine?.stopUtility()}>
                {language.utility.stop}
            </button>
        {/if}
    </section>
{/if}
