<script lang="ts">
    import { onMount } from 'svelte'
    import { language } from 'src/lang'
    import { nodeWorkspaceAvailable, readWorkspaces, type WorkspaceFolderInfo } from 'src/ts/process/utility/nodeWorkspace/nodeWorkspace'
    import { DBState } from 'src/ts/stores.svelte'

    // Folders on the server that no assistant owns, and names in the root that are not workspace folders. Read once per mount
    // and shown as text only: the server never deletes them and this page offers no way to.
    let orphans = $state<WorkspaceFolderInfo[]>([])
    let unknownNames = $state<string[]>([])

    // Every id of a stored assistant record, readable or not, so a record this build cannot read never makes its folder an orphan.
    function ownedIds(): Set<string> {
        const owned = new Set<string>()
        const stored: unknown = DBState.db.utilityAssistants
        if (Array.isArray(stored)) {
            for (const entry of stored) {
                const id: unknown = typeof entry === 'object' && entry !== null ? (entry as { id?: unknown }).id : undefined
                if (typeof id === 'string') {
                    owned.add(id)
                }
            }
        }
        return owned
    }

    onMount(() => {
        void (async () => {
            if (!(await nodeWorkspaceAvailable())) return
            const list = await readWorkspaces()
            if (list.ok === false || list.root === false) return
            const owned = ownedIds()
            orphans = list.folders.filter((folder) => !owned.has(folder.id))
            unknownNames = list.unknown
        })()
    })
</script>

{#if orphans.length > 0 || unknownNames.length > 0}
    <div class="mt-4 flex flex-col gap-2 border-t border-darkborderc pt-4" data-testid="manager-orphan-workspaces" data-part="manager-section">
        <h3 class="text-lg font-bold">{language.utility.manager.orphanWorkspacesTitle}</h3>
        <ul class="flex flex-col gap-1">
            {#each orphans as folder (folder.id)}
                <li class="flex flex-wrap justify-between gap-x-3 text-sm text-textcolor2" data-testid="manager-orphan-workspace" data-part="manager-orphan-row">
                    <span class="min-w-0 [overflow-wrap:anywhere]">{folder.id}</span>
                    <span>{language.utility.manager.orphanWorkspaceSize(folder.files, folder.bytes)}</span>
                </li>
            {/each}
            {#each unknownNames as name (name)}
                <li class="flex flex-wrap justify-between gap-x-3 text-sm text-textcolor2" data-testid="manager-orphan-workspace-unknown" data-part="manager-orphan-row">
                    <span class="min-w-0 [overflow-wrap:anywhere]">{name}</span>
                    <span>{language.utility.manager.orphanWorkspaceUnknown}</span>
                </li>
            {/each}
        </ul>
        <p class="text-sm text-textcolor2" data-part="manager-orphan-hint">{language.utility.manager.orphanWorkspacesHint}</p>
    </div>
{/if}
