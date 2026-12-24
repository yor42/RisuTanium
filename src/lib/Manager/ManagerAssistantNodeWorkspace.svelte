<script lang="ts">
    import { onMount } from 'svelte'
    import { language } from 'src/lang'
    import { nodeWorkspaceAvailable, readFileChangesGrant, readWorkspaces, setFileChangesGrant, setSwitch } from 'src/ts/process/utility/nodeWorkspace/nodeWorkspace'
    import ManagerAssistantWorkspaceFiles from './ManagerAssistantWorkspaceFiles.svelte'
    import ManagerAssistantWorkspaceUndo from './ManagerAssistantWorkspaceUndo.svelte'

    interface Props {
        id: string
        /** The detail's busy flag (a delete is running): the switch cannot be changed. */
        disabled?: boolean
    }

    let { id, disabled = false }: Props = $props()

    // On a page with no server workspace the section renders nothing and sends nothing.
    let available = $state(false)
    let on = $state(false)
    // The files already in the folder: a count, null when the server could not measure it, 'none' when it holds nothing.
    let files = $state<number | null | 'none'>('none')
    let readFailed = $state(false)
    // The saved approval to make file changes without asking holds now: false whenever the workspace is off or a read failed.
    let fileChanges = $state(false)
    let busy = $state(false)
    let notice = $state('')
    const off = $derived(disabled || busy || readFailed)
    const existing = $derived(!on && (files === null || (files !== 'none' && files > 0)))

    async function load(): Promise<void> {
        const list = await readWorkspaces()
        if (list.ok === false) {
            readFailed = true
            fileChanges = false
            return
        }
        readFailed = false
        if (list.root === false) {
            on = list.ids.includes(id)
            files = 'none'
        } else {
            const entry = list.folders.find((folder) => folder.id === id)
            on = entry?.on ?? false
            files = entry === undefined ? 'none' : entry.files
        }
        fileChanges = on ? await readFileChangesGrant(id) : false
    }

    onMount(() => {
        void (async () => {
            if (await nodeWorkspaceAvailable()) {
                available = true
                await load()
            }
        })()
    })

    async function toggle(): Promise<void> {
        if (off) return
        busy = true
        notice = ''
        try {
            const result = await setSwitch(id, !on)
            if (result.ok === false) {
                notice = result.reason === 'server' ? language.utility.manager.nodeWorkspaceServerRefused : language.utility.manager.nodeWorkspaceSwitchFailed
            }
            await load()
        } finally {
            busy = false
        }
    }

    async function toggleFileChanges(): Promise<void> {
        if (off || !on) return
        busy = true
        notice = ''
        const before = fileChanges
        try {
            const result = await setFileChangesGrant(id, !before)
            if (result.ok === false) {
                notice = language.utility.manager.nodeFileChangesFailed
            }
            await load()
            // A failed epoch read after the save leaves the saved approval unknown: the switch keeps what it showed.
            if (result.ok && result.on === null) {
                fileChanges = before
            }
        } finally {
            busy = false
        }
    }
</script>

{#if available}
    <div class="flex flex-col gap-2 border-t border-darkborderc pt-4" data-testid="manager-assistant-node-workspace" data-part="manager-section">
        <button
            type="button"
            role="switch"
            class="risu-focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-textcolor {on ? 'border-borderc bg-selected/30' : 'border-darkborderc bg-darkbg'}"
            aria-checked={on}
            disabled={off}
            data-testid="manager-node-workspace-switch"
            data-part="manager-switch"
            onclick={toggle}
        >
            <span class="min-w-0 [overflow-wrap:anywhere]">{language.utility.manager.nodeWorkspaceSwitch}</span>
            <span class="flex h-6 w-10 shrink-0 items-center rounded-full border border-borderc px-0.5 {on ? 'justify-end bg-selected' : ''}" aria-hidden="true" data-part="manager-switch-track">
                <span class="h-5 w-5 rounded-full bg-textcolor" data-part="manager-switch-thumb"></span>
            </span>
        </button>
        <p class="text-sm text-textcolor2" data-testid="manager-node-workspace-help" data-part="manager-node-workspace-help">{language.utility.manager.nodeWorkspaceHelp}</p>
        {#if existing && files !== 'none'}
            <p class="text-sm text-textcolor2" data-testid="manager-node-workspace-existing" data-part="manager-node-workspace-existing">{language.utility.manager.nodeWorkspaceExisting(files)}</p>
        {/if}
        <button
            type="button"
            role="switch"
            class="risu-focus-ring flex min-h-11 w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-textcolor {fileChanges ? 'border-borderc bg-selected/30' : 'border-darkborderc bg-darkbg'}"
            aria-checked={fileChanges}
            disabled={off || !on}
            data-testid="manager-node-file-changes-switch"
            data-part="manager-switch"
            onclick={toggleFileChanges}
        >
            <span class="min-w-0 [overflow-wrap:anywhere]">{language.utility.manager.nodeFileChangesSwitch}</span>
            <span class="flex h-6 w-10 shrink-0 items-center rounded-full border border-borderc px-0.5 {fileChanges ? 'justify-end bg-selected' : ''}" aria-hidden="true" data-part="manager-switch-track">
                <span class="h-5 w-5 rounded-full bg-textcolor" data-part="manager-switch-thumb"></span>
            </span>
        </button>
        <p class="text-sm text-textcolor2" data-testid="manager-node-file-changes-help" data-part="manager-node-file-changes-help">{language.utility.manager.nodeFileChangesHelp}</p>
        {#if on}
            <ManagerAssistantWorkspaceFiles {id} disabled={off} />
            <ManagerAssistantWorkspaceUndo {id} disabled={off} />
        {/if}
        {#if readFailed}
            <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-node-workspace-read-failed" data-part="manager-alert">{language.utility.manager.nodeWorkspaceReadFailed}</p>
        {/if}
        {#if notice !== ''}
            <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-node-workspace-notice" data-part="manager-alert">{notice}</p>
        {/if}
    </div>
{/if}
