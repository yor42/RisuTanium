<script lang="ts">
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import ManagerAssistantCreate from './ManagerAssistantCreate.svelte'
    import ManagerAssistantDetail from './ManagerAssistantDetail.svelte'
    import ManagerAssistantList from './ManagerAssistantList.svelte'

    interface Props {
        nav: AssistantNav
        onnewpreset: () => void
    }

    let { nav, onnewpreset }: Props = $props()

    // An assistant that is gone (deleted here or by another page) cannot be shown in detail.
    $effect(() => {
        if (nav.view === 'detail' && (nav.selectedId === null || findAssistant(nav.selectedId) === undefined)) {
            nav.notesFor = null
            nav.view = 'list'
        }
    })

    // Back steps out of the notes view, then the detail or create view; a layer the memory screens add registers its own
    // handler later, so it runs before this one. The list is the surface's own level and Back there is the App bridge.
    // Only the open/closed change re-registers, so a layer registered above it keeps its place on the stack.
    const inner = $derived(nav.view !== 'list' || nav.notesFor !== null)
    $effect(() => {
        if (!inner) return
        return registerBackHandler(backCloseHandler({
            isOpen: () => nav.view !== 'list' || nav.notesFor !== null,
            snapshot: () => nav.depth,
            close: () => { nav.back() },
        }))
    })
</script>

<div class="flex min-w-0 flex-col" data-testid="manager-assistants" data-part="manager-assistants">
    {#if nav.notesFor !== null}
        <!-- Mount point of the notes view (B1c); empty here. -->
        <div data-testid="manager-assistant-notes" data-assistant-id={nav.notesFor}></div>
    {:else if nav.view === 'create'}
        <ManagerAssistantCreate {nav} {onnewpreset} />
    {:else if nav.view === 'detail' && nav.selectedId !== null}
        {#key nav.selectedId}
            <ManagerAssistantDetail {nav} id={nav.selectedId} ondeleted={() => { nav.view = 'list' }} />
        {/key}
    {:else}
        <ManagerAssistantList selectedId={nav.selectedId} onselect={(id) => nav.openDetail(id)} onnew={() => nav.openCreate()} />
    {/if}
</div>
