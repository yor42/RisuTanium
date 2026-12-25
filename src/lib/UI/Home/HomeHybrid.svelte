<script lang="ts">
    import { PlusIcon, SlidersHorizontalIcon, SparklesIcon, ToolboxIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { openManager } from 'src/ts/manager/managerOpen'
    import { DBState } from 'src/ts/stores.svelte'
    import { assistantLabel, liveAssistants } from 'src/ts/process/utility/assistants/assistantModel'
    import { canStartHybrid } from 'src/ts/process/utility/assistants/hybridPersona'
    import { conversationTitle } from 'src/ts/process/utility/conversations/conversationTitle'
    import MainMenu from '../MainMenu.svelte'
    import { formatWhen } from '../../Utility/formatWhen'
    import { openHybridConversation, openPersonaPresetEditor, openUtilityHistory, startHybridConversation } from '../../Utility/hybridEntry'
    import { openGeneralSideChat } from '../../SideChat/sideChatEntry'
    import HomeActivity from './HomeActivity.svelte'
    import HomeGreeting from './HomeGreeting.svelte'
    import HomeRunCard from './HomeRunCard.svelte'
    import { openHomePlayground } from './homeDrawerItems'
    import { HYBRID_CHIP_LIMIT, hasReadableConversation, personaChips, recentHybridRows, workspaceChips } from './homeHybrid'
    import type { HomeBand } from './homeLayout'

    interface Props {
        band: HomeBand
    }

    let { band }: Props = $props()

    const uid = $props.id()
    const recentHeadingId = `${uid}-home-hybrid-recent`
    const startHeadingId = `${uid}-home-hybrid-start`

    // Absent lists read as empty: a profile that never used Utility has none of the three fields.
    const saved = $derived(DBState.db.utilityConversations ?? [])
    const workspaces = $derived(DBState.db.utilityWorkspaces ?? [])
    const presets = $derived(DBState.db.taskPresets ?? [])
    const workspaceIds = $derived(new Set(workspaces.map((workspace) => workspace.id)))
    const assistantIds = $derived(new Set(liveAssistants().flatMap((assistant) => assistant.id === null ? [] : [assistant.id])))
    const rows = $derived(recentHybridRows(saved, workspaceIds, assistantIds, conversationTitle))
    const showAll = $derived(hasReadableConversation(saved))
    const workspaceList = $derived(workspaceChips(workspaces))
    const personaList = $derived(personaChips(presets))
    const assistantList = $derived(liveAssistants().slice(0, HYBRID_CHIP_LIMIT))

    // One action runs at a time: a tap while another is still asking or preparing is dropped, as the pill's pending flag does.
    let busy = false
    async function run(action: () => Promise<boolean>): Promise<void> {
        if (busy) return
        busy = true
        try {
            await action()
        } finally {
            busy = false
        }
    }

    const buttonClass = 'risu-focus-ring flex min-h-11 items-center gap-2 rounded-md border border-borderc/10 bg-darkbg px-4 py-2 text-textcolor hover:bg-selected/50'
    const chipClass = 'risu-focus-ring min-h-11 max-w-full rounded-md border border-borderc/10 bg-darkbg px-4 py-2 text-left text-textcolor [overflow-wrap:anywhere] hover:bg-selected/50'
    const headingClass = 'mb-[var(--home-space-8)] text-[length:var(--home-text-lg)] font-bold tracking-[var(--home-tracking-h1)]'
    const groupLabelClass = 'mb-[var(--home-space-4)] text-[length:var(--home-text-sm)] font-bold text-[color:var(--home-ink-2)]'
</script>

{#snippet homeHeader()}
    <HomeGreeting eyebrow={language.settingsShellModesNameHybrid} title={language.homeHybridHeading} />
    <!-- On the phone the drawer carries the Playground entry. -->
    <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" data-testid="hybrid-home-new" class={buttonClass} onclick={() => run(() => startHybridConversation({}))}>
            <PlusIcon size={18} />
            {language.homeHybridNew}
        </button>
        <button type="button" data-testid="hybrid-home-manage" class={buttonClass} onclick={() => openManager({ tab: 'presets', mode: 'hybrid' })}>
            <SlidersHorizontalIcon size={18} />
            {language.utility.manager.manage}
        </button>
        {#if DBState.db.irisEnabled === true}
            <button type="button" data-testid="hybrid-home-side-chat" class={buttonClass} onclick={() => run(async () => (await openGeneralSideChat()) === 'opened')}>
                <SparklesIcon size={18} />
                {language.utility.sideChatGeneralTitle}
            </button>
        {/if}
        {#if band !== 'phone'}
            <button type="button" class={buttonClass} onclick={openHomePlayground}>
                <ToolboxIcon size={18} />
                {language.playground.playground}
            </button>
        {/if}
    </div>
    <HomeActivity />
{/snippet}

{#snippet homeStage()}
    <HomeRunCard {saved} mode="hybrid" titleOf={conversationTitle} />
    <section data-part="home-tasks-panel" aria-labelledby={recentHeadingId}>
        <h2 id={recentHeadingId} data-part="home-heading" class={headingClass}>{language.homeHybridRecentHeading}</h2>
        {#if rows.length > 0}
            <ul class="flex flex-col gap-[var(--home-space-4)]">
                {#each rows as row (row.id)}
                    <li class="min-w-0">
                        <button
                            type="button"
                            data-part="home-thread-row"
                            class="{chipClass} flex w-full flex-col items-start"
                            onclick={() => run(() => openHybridConversation(row.id))}
                        >
                            <span data-part="home-thread-title" class="font-bold [overflow-wrap:anywhere]">{row.title === '' ? language.utility.history.untitled : row.title}</span>
                            <time data-part="home-thread-time" class="text-[length:var(--home-text-sm)] text-[color:var(--home-ink-3)]">{language.utility.history.updated(formatWhen(row.updatedAt))}</time>
                            {#if row.note === 'newer'}
                                <span class="text-[length:var(--home-text-sm)] text-draculared">{language.utility.history.needsNewer}</span>
                            {:else if row.note === 'assistant'}
                                <span class="text-[length:var(--home-text-sm)] text-draculared">{language.utility.history.assistantGone}</span>
                            {:else if row.note === 'workspace'}
                                <span class="text-[length:var(--home-text-sm)] text-draculared">{language.utility.history.workspaceGone}</span>
                            {/if}
                        </button>
                    </li>
                {/each}
            </ul>
        {:else}
            <p class="text-[color:var(--home-ink-2)]">{language.homeHybridRecentEmpty}</p>
        {/if}
        {#if showAll}
            <button type="button" data-testid="hybrid-home-all" class="{buttonClass} mt-[var(--home-space-6)]" onclick={openUtilityHistory}>
                {language.homeHybridSeeAll}
            </button>
        {/if}
    </section>
    <section aria-labelledby={startHeadingId}>
        <h2 id={startHeadingId} data-part="home-heading" class={headingClass}>{language.homeHybridStartHeading}</h2>
        {#if workspaceList.length > 0}
            <div class="mb-[var(--home-space-8)]">
                <p class={groupLabelClass}>{language.utility.workspaces.heading}</p>
                <div role="group" aria-label={language.utility.workspaces.heading} data-part="home-quick-list" class="flex flex-wrap gap-[var(--home-space-4)]">
                    {#each workspaceList as workspace (workspace.id)}
                        <button type="button" data-part="home-quick-start" class={chipClass} onclick={() => run(() => startHybridConversation({ workspaceId: workspace.id }))}>{workspace.name}</button>
                    {/each}
                </div>
            </div>
        {/if}
        {#if personaList.length > 0}
            <div class="mb-[var(--home-space-8)]">
                <p class={groupLabelClass}>{language.homeHybridPersonaPresets}</p>
                <div role="group" aria-label={language.homeHybridPersonaPresets} data-part="home-quick-list" class="flex flex-wrap gap-[var(--home-space-4)]">
                    {#each personaList as preset (preset.id)}
                        <button type="button" data-part="home-quick-start" class={chipClass} onclick={() => run(() => startHybridConversation({ presetId: preset.id }))}>{preset.name === '' ? language.utility.editor.untitled : preset.name}</button>
                    {/each}
                </div>
            </div>
        {/if}
        {#if assistantList.length > 0}
            <div class="mb-[var(--home-space-8)]">
                <p class={groupLabelClass}>{language.homeAssistantsHeading}</p>
                <div role="group" aria-label={language.homeAssistantsHeading} data-part="home-quick-list" class="flex flex-wrap gap-[var(--home-space-4)]">
                    {#each assistantList as assistant (assistant.id)}
                        {@const presetGone = !presets.some((preset) => preset.id === assistant.presetId)}
                        {@const startable = !presetGone && assistant.id !== null && canStartHybrid(assistant.id)}
                        <button
                            type="button"
                            data-part="home-quick-start"
                            data-testid="home-assistant-chip"
                            class={chipClass}
                            disabled={!startable}
                            onclick={() => { const id = assistant.id; if (id !== null) void run(() => startHybridConversation({ assistantId: id })) }}
                        >
                            {assistantLabel(assistant)}
                            {#if !startable}
                                <span class="block text-[length:var(--home-text-sm)] text-[color:var(--home-ink-2)]">{presetGone ? language.utility.manager.startAssistantChoosePreset : language.utility.manager.startHybridNeedsPersona}</span>
                            {/if}
                        </button>
                    {/each}
                </div>
            </div>
        {/if}
        {#if workspaceList.length === 0 && personaList.length === 0 && assistantList.length === 0}
            <p class="mb-[var(--home-space-6)] text-[color:var(--home-ink-2)]">{language.homeHybridStartEmpty}</p>
            <button type="button" data-testid="hybrid-home-create-preset" class={buttonClass} onclick={() => run(openPersonaPresetEditor)}>
                {language.utility.createPersonaPreset}
            </button>
        {/if}
    </section>
{/snippet}

<div class="min-h-0 flex-1">
    <MainMenu header={homeHeader} stage={homeStage} />
</div>
