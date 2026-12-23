<script lang="ts">
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import type { AssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import { assistantLabel, findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import AssistantNotesManager from '../Utility/memory/AssistantNotesManager.svelte'
    import ManagerAssistantCreate from './ManagerAssistantCreate.svelte'
    import ManagerAssistantCreatedNotice from './ManagerAssistantCreatedNotice.svelte'
    import ManagerAssistantDetail from './ManagerAssistantDetail.svelte'
    import ManagerAssistantFromCharacter from './ManagerAssistantFromCharacter.svelte'
    import ManagerAssistantList from './ManagerAssistantList.svelte'
    import ManagerAssistantOrphanWorkspaces from './ManagerAssistantOrphanWorkspaces.svelte'
    import ManagerAssistantSource from './ManagerAssistantSource.svelte'
    import ManagerAssistantStart from './ManagerAssistantStart.svelte'

    interface Props {
        nav: AssistantNav
        onnewpreset: () => void
    }

    let { nav, onnewpreset }: Props = $props()

    // The assistant of the open notes view. A `$derived`, so an assistant another page removed renders nothing for that frame
    // and the leave effect below moves to the list; the label is never asked for a missing assistant.
    const notesView = $derived(nav.notesFor === null ? undefined : findAssistant(nav.notesFor))

    // An assistant that is gone (deleted here or by another page) cannot be shown in detail.
    $effect(() => {
        if (nav.view === 'detail' && (nav.selectedId === null || findAssistant(nav.selectedId) === undefined)) {
            nav.closeNotes()
            nav.view = 'list'
        }
    })

    // Back steps out of the note editor, the notes view, then the detail or create view: those layers are state on `nav`, and
    // the header Back and this handler both close them through `nav.back()`. A memory sheet registers its own handler later,
    // so it runs before this one. The list is the surface's own level and Back there is the App bridge.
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
        <div data-testid="manager-assistant-notes" data-assistant-id={nav.notesFor}>
            {#if notesView !== undefined}
                <AssistantNotesManager {nav} assistantId={nav.notesFor} assistantLabel={assistantLabel(notesView)} />
            {/if}
        </div>
    {:else if nav.view === 'create'}
        {#if nav.createStep === 'start'}
            <ManagerAssistantStart {nav} />
        {:else if nav.createStep === 'blank'}
            <ManagerAssistantCreate {nav} {onnewpreset} />
        {:else if nav.createStep === 'preview' && nav.fromChar !== null}
            <ManagerAssistantFromCharacter {nav} draft={nav.fromChar} {onnewpreset} />
        {:else}
            <ManagerAssistantSource {nav} />
        {/if}
    {:else if nav.view === 'detail' && nav.selectedId !== null}
        {#if nav.createdNotice !== null && nav.createdNotice.id === nav.selectedId}
            <ManagerAssistantCreatedNotice {nav} />
        {/if}
        {#key nav.selectedId}
            <ManagerAssistantDetail {nav} id={nav.selectedId} ondeleted={() => { nav.view = 'list' }} />
        {/key}
    {:else}
        <ManagerAssistantList
            selectedId={nav.selectedId}
            onselect={(id) => nav.openDetail(id)}
            onnew={() => nav.openCreate()}
            profileFocus={nav.profileFocus}
            onprofilefocusdone={() => { nav.profileFocus = false }}
        />
        <ManagerAssistantOrphanWorkspaces />
    {/if}
</div>
