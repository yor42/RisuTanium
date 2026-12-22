<script lang="ts">
    import { ArrowLeft } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import { draftFromCharacter, findLibrarySource, isArchivedSource } from 'src/ts/manager/assistantFromCharacterDraft'
    import { managerLayoutOf } from 'src/ts/manager/managerLayout'
    import { createAssistantNav } from 'src/ts/manager/assistantNav.svelte'
    import { closeManager, takeManagerRequest, type ManagerTab } from 'src/ts/manager/managerOpen'
    import { addPreset } from 'src/ts/manager/presetActions'
    import { findAssistant } from 'src/ts/process/utility/assistants/assistantModel'
    import { DBState } from 'src/ts/stores.svelte'
    import { declareSurface } from 'src/ts/themePack/surfaceGate.svelte'
    import MemoryDialogHost from '../Utility/memory/MemoryDialogHost.svelte'
    import ManagerAssistants from './ManagerAssistants.svelte'
    import ManagerDuplicateDialog from './ManagerDuplicateDialog.svelte'
    import ManagerPresetEditor from './ManagerPresetEditor.svelte'
    import ManagerPresetList from './ManagerPresetList.svelte'
    import ManagerVoicesDialog from './ManagerVoicesDialog.svelte'

    // The entry that opened the manager may ask for a preset once; read at creation, so a remount asks for nothing.
    const request = takeManagerRequest()

    $effect(() => declareSurface('manager'))

    // A cover over the manager hides it and the bound width reads 0; the layout keeps the last real measurement so a
    // hidden manager neither flips to the stacked layout nor registers a Back handler above the cover's.
    let measuredWidth = $state(0)
    let width = $state(0)
    $effect(() => {
        if (measuredWidth > 0) width = measuredWidth
    })
    const layout = $derived(managerLayoutOf(width))
    const stacked = $derived(layout === 'stack')

    const presets = $derived(DBState.db.taskPresets ?? [])
    let selectedId = $state<string | null>(null)
    // Below the split width only one pane shows; a wider screen shows both and ignores this.
    let view = $state<'list' | 'editor'>('list')
    const selected = $derived(presets.find((preset) => preset.id === selectedId))

    if (request.newPreset) {
        selectedId = addPreset()
        view = 'editor'
    }
    else if (request.focusPresetId !== undefined && (DBState.db.taskPresets ?? []).some((preset) => preset.id === request.focusPresetId)) {
        selectedId = request.focusPresetId
        view = 'editor'
    }

    // The assistants tab keeps its place here, so a switch to the presets tab and back (or the "New preset" round trip of the
    // create view) finds it as it was.
    const assistantNav = createAssistantNav()
    let tab = $state<ManagerTab>(request.tab === 'assistants' || request.focusAssistantId !== undefined || request.fromCharacterId !== undefined ? 'assistants' : 'presets')
    if (request.focusAssistantId !== undefined && findAssistant(request.focusAssistantId) !== undefined) {
        assistantNav.openDetail(request.focusAssistantId)
        assistantNav.voiceFocus = request.focusVoice === true
        assistantNav.foldersFocus = request.focusFolders === true
    }
    // A grid entry for one library character: a live one opens its preview at once, an archived one is read by the source
    // step first, and one that is gone shows the source step with the reason.
    if (request.fromCharacterId !== undefined) {
        const source = findLibrarySource(request.fromCharacterId)
        if (source === undefined) {
            assistantNav.openCreate()
            assistantNav.chooseFromCharacter()
            assistantNav.sourceMessage = language.utility.manager.fromCharacter.sourceGone
        }
        else if (isArchivedSource(source)) {
            assistantNav.openFromArchived(source.chaId)
        }
        else {
            assistantNav.openFromCharacter(draftFromCharacter(source, 'grid'))
        }
    }

    // The page roots a memory sheet makes inert: everything of the manager except the host itself.
    let headerRoot = $state<HTMLElement>()
    let tabsRoot = $state<HTMLElement>()
    let bodyRoot = $state<HTMLElement>()
    const sheetBackground = $derived([headerRoot, tabsRoot, bodyRoot].filter((root): root is HTMLElement => root !== undefined))

    const tabs: ReadonlyArray<readonly [ManagerTab, string]> = [['presets', language.utility.manager.tabPresets], ['assistants', language.utility.manager.tabAssistants]]

    function newPresetForAssistant(): void {
        selectedId = addPreset()
        assistantNav.createPresetId = selectedId
        assistantNav.returnToCreate = true
        view = 'editor'
        tab = 'presets'
    }

    // Back from the preset editor that the create view opened returns to the create view with that preset chosen.
    function returnToCreate(): void {
        assistantNav.returnToCreate = false
        tab = 'assistants'
    }

    // A preset that went away (deleted here, or by another page) leaves the editor for the list.
    $effect(() => {
        if (selectedId !== null && selected === undefined) {
            selectedId = null
            view = 'list'
        }
    })

    // The manager's own close is the App bridge (Back at the list closes it). The editor pane of the stacked layout is
    // the one layer above it, and it steps back to the list like the header button does.
    $effect(() => {
        if (!stacked || view !== 'editor' || tab !== 'presets') return
        return registerBackHandler(backCloseHandler({
            isOpen: () => stacked && view === 'editor' && tab === 'presets',
            snapshot: () => view,
            close: () => { view = 'list' },
        }))
    })

    // Declared after the editor handler above, so it runs first: the round trip returns before the editor steps to its list.
    $effect(() => {
        if (tab !== 'presets' || !assistantNav.returnToCreate) return
        return registerBackHandler(backCloseHandler({
            isOpen: () => tab === 'presets' && assistantNav.returnToCreate,
            snapshot: () => tab,
            close: returnToCreate,
        }))
    })

    function goBack(): void {
        if (tab === 'presets' && assistantNav.returnToCreate) {
            returnToCreate()
        }
        else if (tab === 'assistants' && assistantNav.back()) {
            // One layer of the assistants tab closed.
        }
        else if (tab === 'presets' && stacked && view === 'editor') {
            view = 'list'
        }
        else {
            closeManager()
        }
    }

    function select(id: string): void {
        selectedId = id
        view = 'editor'
    }

    function create(): void {
        select(addPreset())
    }

    const title = $derived(tab === 'assistants' ? language.utility.manager.assistantsTitle : stacked && view === 'editor' && selected !== undefined ? (selected.name || language.utility.editor.untitled) : language.utility.manager.title)
</script>

<div class="flex h-full w-full min-w-0 flex-col bg-bgcolor text-textcolor" data-testid="manager-screen" data-part="manager-screen" data-layout={layout} bind:clientWidth={measuredWidth}>
    <div class="flex w-full shrink-0 items-center gap-2 border-b border-darkborderc px-2 py-2" data-testid="manager-header" data-part="manager-header" bind:this={headerRoot}>
        <button type="button" class="risu-focus-ring flex min-h-11 min-w-11 items-center justify-center text-textcolor2 hover:text-textcolor" aria-label={language.utility.back} data-testid="manager-back" data-part="manager-back" onclick={goBack}>
            <ArrowLeft />
        </button>
        <h1 class="min-w-0 text-2xl font-bold [overflow-wrap:anywhere]" data-part="manager-title">{title}</h1>
    </div>
    <div class="flex w-full shrink-0 gap-2 border-b border-darkborderc px-2 py-1" role="tablist" aria-label={language.utility.manager.tabsLabel} data-testid="manager-tabs" bind:this={tabsRoot}>
        {#each tabs as [name, label] (name)}
            <button
                type="button"
                role="tab"
                aria-selected={tab === name}
                data-testid="manager-tab-{name}"
                class="risu-focus-ring min-h-11 rounded-md px-4 {tab === name ? 'bg-selected/30 text-textcolor' : 'text-textcolor2 hover:text-textcolor'}"
                onclick={() => { tab = name; assistantNav.returnToCreate = false }}
            >{label}</button>
        {/each}
    </div>
    <!-- Each scrolling pane is the containing block of its positioned descendants (the visually hidden inputs and live
         regions), so they scroll and clip with it. Without it they sit against the page and stretch it past the screen,
         and the page itself can then scroll: bringing a focused field above the soft keyboard would move the whole manager
         up and leave a blank band above the keyboard. -->
    <div class="flex min-h-0 w-full grow {stacked ? 'flex-col' : 'flex-row'}" data-part="manager-body" bind:this={bodyRoot}>
        {#if tab === 'assistants'}
            <div class="relative min-h-0 min-w-0 grow overflow-y-auto p-4" data-testid="manager-assistants-pane">
                <ManagerAssistants nav={assistantNav} onnewpreset={newPresetForAssistant} />
            </div>
        {/if}
        {#if tab === 'presets' && (!stacked || view === 'list')}
            <div class="relative min-h-0 overflow-y-auto p-4 {stacked ? 'w-full' : 'w-72 shrink-0 border-r border-darkborderc'}" data-testid="manager-list-pane" data-part="manager-list-pane">
                <ManagerPresetList {presets} selectedId={selectedId} onselect={select} onnew={create} />
            </div>
        {/if}
        {#if tab === 'presets' && (!stacked || view === 'editor')}
            <div class="relative min-h-0 min-w-0 grow overflow-y-auto p-4" data-testid="manager-editor-pane" data-part="manager-editor-pane">
                {#if selected !== undefined}
                    {#key selected.id}
                        <ManagerPresetEditor
                            preset={selected}
                            mode={request.mode}
                            onremoved={() => { selectedId = null; view = 'list' }}
                            onduplicated={(id) => { selectedId = id }}
                        />
                    {/key}
                {:else}
                    <p class="text-textcolor2" data-testid="manager-choose" data-part="manager-choose">{language.utility.editor.choose}</p>
                {/if}
            </div>
        {/if}
    </div>
    <!-- The one host for the manager's own dialogs: a root child, outside the scrolling panes and every view, so it lives as long as the manager. -->
    <div data-testid="manager-dialog-host">
        {#if assistantNav.dialog?.kind === 'duplicate'}
            <ManagerDuplicateDialog nav={assistantNav} id={assistantNav.dialog.id} />
        {:else if assistantNav.dialog?.kind === 'voices'}
            <ManagerVoicesDialog nav={assistantNav} from={assistantNav.dialog.from} background={sheetBackground} />
        {/if}
        <MemoryDialogHost background={sheetBackground} />
    </div>
</div>
