<script lang="ts">
    import { ArrowLeft } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers'
    import { managerLayoutOf } from 'src/ts/manager/managerLayout'
    import { closeManager, takeManagerRequest } from 'src/ts/manager/managerOpen'
    import { addPreset } from 'src/ts/manager/presetActions'
    import { DBState } from 'src/ts/stores.svelte'
    import { declareSurface } from 'src/ts/themePack/surfaceGate.svelte'
    import ManagerPresetEditor from './ManagerPresetEditor.svelte'
    import ManagerPresetList from './ManagerPresetList.svelte'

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
        if (!stacked || view !== 'editor') return
        return registerBackHandler(backCloseHandler({
            isOpen: () => stacked && view === 'editor',
            snapshot: () => view,
            close: () => { view = 'list' },
        }))
    })

    function goBack(): void {
        if (stacked && view === 'editor') {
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

    const title = $derived(stacked && view === 'editor' && selected !== undefined ? (selected.name || language.utility.editor.untitled) : language.utility.manager.title)
</script>

<div class="flex h-full w-full min-w-0 flex-col bg-bgcolor text-textcolor" data-testid="manager-screen" data-part="manager-screen" data-layout={layout} bind:clientWidth={measuredWidth}>
    <div class="flex w-full shrink-0 items-center gap-2 border-b border-darkborderc px-2 py-2" data-testid="manager-header" data-part="manager-header">
        <button type="button" class="risu-focus-ring flex min-h-11 min-w-11 items-center justify-center text-textcolor2 hover:text-textcolor" aria-label={language.utility.back} data-testid="manager-back" data-part="manager-back" onclick={goBack}>
            <ArrowLeft />
        </button>
        <h1 class="min-w-0 text-2xl font-bold [overflow-wrap:anywhere]" data-part="manager-title">{title}</h1>
    </div>
    <div class="flex min-h-0 w-full grow {stacked ? 'flex-col' : 'flex-row'}" data-part="manager-body">
        {#if !stacked || view === 'list'}
            <div class="min-h-0 overflow-y-auto p-4 {stacked ? 'w-full' : 'w-72 shrink-0 border-r border-darkborderc'}" data-testid="manager-list-pane" data-part="manager-list-pane">
                <ManagerPresetList {presets} selectedId={selectedId} onselect={select} onnew={create} />
            </div>
        {/if}
        {#if !stacked || view === 'editor'}
            <div class="min-h-0 min-w-0 grow overflow-y-auto p-4" data-testid="manager-editor-pane" data-part="manager-editor-pane">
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
    <div data-testid="manager-dialog-host"></div>
</div>
