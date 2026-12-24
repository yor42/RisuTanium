<script lang="ts">
    import { onDestroy, onMount } from 'svelte'
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import { selectMultipleFileObjects } from 'src/ts/util'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import type { FolderListEntry } from 'src/ts/process/mcp/folder/folderBackend'
    import { fillTemplate, type UndoPart } from 'src/ts/process/mcp/folder/folderUndoUi'
    import {
        downloadWorkspaceFile, listWorkspaceDir, saveWorkspaceDownload, uploadWorkspaceBatch, WORKSPACE_FILE_MAX,
        type WorkspaceReason, type WorkspaceUploadOutcome,
    } from 'src/ts/process/utility/nodeWorkspace/nodeWorkspaceFiles'

    interface Props {
        id: string
        /** The detail's busy flag: nothing in the panel starts while it is set. */
        disabled?: boolean
    }

    let { id, disabled = false }: Props = $props()

    type Line = { parts: UndoPart[], warn: boolean }

    const manager = language.utility.manager

    const REASON_WORD = {
        'too-large': 'tooLarge',
        'bad-name': 'badName',
        'exists-folder': 'existsFolder',
        link: 'link',
        changed: 'changed',
        full: 'full',
        off: 'off',
        'read-only': 'readOnly',
        'in-use': 'inUse',
        io: 'io',
        'case-clash': 'caseClash',
        'root-missing': 'rootMissing',
        unavailable: 'unavailable',
        gone: 'gone',
    } as const satisfies Record<WorkspaceReason, keyof typeof manager.nodeFilesReason>

    // The folder shown, relative to the workspace root; '' is the root.
    let dir = $state('')
    let entries = $state<FolderListEntry[]>([])
    let truncated = $state(false)
    let listState = $state<'loading' | 'ready' | 'failed'>('loading')
    let lines = $state<Line[]>([])
    // An upload batch or a download is running: Upload, Download and folder navigation wait for it.
    let running = $state(false)
    const locked = $derived(disabled || running)
    const segments = $derived(dir === '' ? [] : dir.split('/'))

    // False once the panel is gone: nothing sends or asks after that.
    let alive = true
    let token = 0

    onDestroy(() => {
        alive = false
    })

    const nameText = (name: string): UndoPart => ({ text: escapeBidiControls(name), path: true })

    function line(template: string, name: string, reason: WorkspaceReason | null, warn: boolean): Line {
        const values: Record<string, UndoPart> = { name: nameText(name) }
        if (reason !== null) {
            values.reason = { text: manager.nodeFilesReason[REASON_WORD[reason]] }
        }
        return { parts: fillTemplate(template, values), warn }
    }

    const childPath = (name: string): string => dir === '' ? name : `${dir}/${name}`

    async function load(): Promise<void> {
        const mine = ++token
        const target = dir
        listState = 'loading'
        const listing = await listWorkspaceDir(id, target)
        if (!alive || mine !== token) return
        if (listing.ok === false) {
            entries = []
            truncated = false
            listState = 'failed'
            return
        }
        entries = listing.entries
        truncated = listing.truncated
        listState = 'ready'
    }

    onMount(() => {
        void load()
    })

    function open(path: string): void {
        if (locked) return
        dir = path
        lines = []
        void load()
    }

    function up(): void {
        open(segments.slice(0, -1).join('/'))
    }

    async function confirmReplace(name: string): Promise<boolean> {
        if (!alive) return false
        return await alertConfirm(manager.nodeFilesReplaceConfirm.replace('{name}', () => escapeBidiControls(name)))
    }

    function outcomeLine(outcome: WorkspaceUploadOutcome): Line | null {
        switch (outcome.kind) {
            case 'uploaded':
                return null
            case 'kept':
                return line(manager.nodeFilesKept, outcome.name, null, false)
            case 'unknown':
                return line(manager.nodeFilesUploadUnknown, outcome.name, null, true)
            case 'refused':
                return line(manager.nodeFilesNotUploaded, outcome.name, outcome.reason, true)
        }
    }

    async function upload(): Promise<void> {
        if (locked) return
        const picked = await selectMultipleFileObjects(['*'])
        if (!alive || picked === null || running) return
        // The folder is fixed for the whole batch: navigation is disabled while it runs.
        const target = dir
        running = true
        lines = []
        try {
            const batch = await uploadWorkspaceBatch(id, target, picked, confirmReplace, { alive: () => alive })
            if (!alive) return
            const next: Line[] = []
            for (const outcome of batch.outcomes) {
                const result = outcomeLine(outcome)
                if (result !== null) {
                    next.push(result)
                }
            }
            if (batch.skipped > 0) {
                next.push({ parts: [{ text: manager.nodeFilesRestNotUploaded }], warn: true })
            }
            const uploaded = batch.outcomes.filter((outcome) => outcome.kind === 'uploaded').length
            if (uploaded > 0) {
                next.push({ parts: [{ text: manager.nodeFilesUploaded(uploaded) }], warn: false })
            }
            lines = next
        } finally {
            running = false
        }
        if (alive) {
            await load()
        }
    }

    async function download(entry: FolderListEntry): Promise<void> {
        if (locked) return
        running = true
        lines = []
        try {
            const outcome = await downloadWorkspaceFile(id, dir, entry)
            if (!alive) return
            if (outcome.kind === 'refused') {
                lines = [line(manager.nodeFilesDownloadFailed, outcome.name, outcome.reason, true)]
                return
            }
            try {
                await saveWorkspaceDownload(outcome.name, outcome.bytes)
            } catch {
                if (alive) {
                    lines = [line(manager.nodeFilesDownloadFailed, outcome.name, 'io', true)]
                }
            }
        } finally {
            running = false
        }
    }

    const downloadLabel = (name: string): string => manager.nodeFilesDownloadName.replace('{name}', () => escapeBidiControls(name))

    function sizeText(bytes: number): string {
        if (bytes < 1024) return `${bytes} B`
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
        return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
    }

    const tooBig = (entry: FolderListEntry): boolean => entry.size > WORKSPACE_FILE_MAX || entry.large === true
</script>

<div class="flex flex-col gap-2" data-testid="manager-node-files" data-part="manager-node-files">
    <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-bold text-textcolor">{manager.nodeFilesHeading}</h3>
        <button
            type="button"
            class="risu-focus-ring min-h-11 rounded-md border border-borderc bg-darkbutton px-3 py-2 text-textcolor disabled:opacity-50"
            disabled={locked}
            data-testid="manager-node-files-upload"
            onclick={upload}
        >{manager.nodeFilesUpload}</button>
    </div>
    <div class="flex flex-wrap items-center gap-1 text-sm text-textcolor2" data-testid="manager-node-files-path" data-part="manager-node-files-path">
        <button
            type="button"
            class="risu-focus-ring min-h-11 rounded-md px-2 text-left text-textcolor disabled:opacity-50"
            disabled={locked || dir === ''}
            data-testid="manager-node-files-up"
            onclick={up}
        >{manager.nodeFilesUp}</button>
        <button
            type="button"
            class="risu-focus-ring min-h-11 rounded-md px-2 text-left text-textcolor disabled:opacity-50"
            disabled={locked || dir === ''}
            data-testid="manager-node-files-crumb"
            onclick={() => open('')}
        >{manager.nodeFilesRoot}</button>
        {#each segments as segment, index}
            <span aria-hidden="true">/</span>
            {#if index === segments.length - 1}
                <bdi class="break-all text-textcolor" data-testid="manager-node-files-here">{escapeBidiControls(segment)}</bdi>
            {:else}
                <button
                    type="button"
                    class="risu-focus-ring min-h-11 rounded-md px-2 text-left text-textcolor disabled:opacity-50"
                    disabled={locked}
                    data-testid="manager-node-files-crumb"
                    onclick={() => open(segments.slice(0, index + 1).join('/'))}
                ><bdi class="break-all">{escapeBidiControls(segment)}</bdi></button>
            {/if}
        {/each}
    </div>
    {#if listState === 'failed'}
        <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-node-files-list-failed" data-part="manager-alert">{manager.nodeFilesListFailed}</p>
        <button
            type="button"
            class="risu-focus-ring min-h-11 self-start rounded-md border border-borderc bg-darkbutton px-3 py-2 text-textcolor"
            data-testid="manager-node-files-retry"
            data-part="manager-node-files-retry"
            onclick={() => void load()}
        >{manager.nodeFilesRetry}</button>
    {:else if listState === 'ready' && entries.length === 0}
        <p class="text-sm text-textcolor2" data-testid="manager-node-files-empty" data-part="manager-node-files-notice">{manager.nodeFilesEmpty}</p>
    {:else if listState === 'ready'}
        <ul class="flex flex-col gap-1" data-testid="manager-node-files-list" data-part="manager-node-files-list">
            {#each entries as entry}
                <li class="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-md border border-darkborderc bg-darkbg px-3 py-1" data-testid="manager-node-files-row" data-part="manager-node-files-row">
                    <span class="min-w-0 flex-1 [overflow-wrap:anywhere]">
                        {#if entry.kind === 'dir' && entry.link !== true && entry.unaddressable !== true}
                            <button
                                type="button"
                                class="risu-focus-ring min-h-11 rounded-md text-left text-textcolor disabled:opacity-50"
                                disabled={locked}
                                data-testid="manager-node-files-open"
                                onclick={() => open(childPath(entry.name))}
                            ><bdi class="break-all">{escapeBidiControls(entry.name)}</bdi> /</button>
                        {:else}
                            <bdi class="break-all text-textcolor" data-testid="manager-node-files-name">{escapeBidiControls(entry.name)}</bdi>{entry.kind === 'dir' ? ' /' : ''}
                        {/if}
                    </span>
                    {#if entry.kind === 'file'}
                        <span class="text-sm text-textcolor2" data-testid="manager-node-files-size" data-part="manager-node-files-meta">{sizeText(entry.size)}</span>
                    {/if}
                    {#if entry.link === true}
                        <span class="text-sm text-textcolor2" data-testid="manager-node-files-link" data-part="manager-node-files-notice">{manager.nodeFilesLink}</span>
                    {:else if entry.unaddressable === true}
                        <span class="text-sm text-textcolor2" data-testid="manager-node-files-unaddressable" data-part="manager-node-files-notice">{manager.nodeFilesBadName}</span>
                    {:else if entry.kind === 'file'}
                        {#if tooBig(entry)}
                            <span class="text-sm text-textcolor2" data-testid="manager-node-files-over-limit" data-part="manager-node-files-notice">{manager.nodeFilesOverLimit}</span>
                        {/if}
                        <button
                            type="button"
                            class="risu-focus-ring min-h-11 rounded-md border border-borderc bg-darkbutton px-3 py-2 text-textcolor disabled:opacity-50"
                            disabled={locked || tooBig(entry)}
                            aria-label={downloadLabel(entry.name)}
                            data-testid="manager-node-files-download"
                            onclick={() => void download(entry)}
                        >{manager.nodeFilesDownload}</button>
                    {/if}
                </li>
            {/each}
        </ul>
        {#if truncated}
            <p class="text-sm text-textcolor2" data-testid="manager-node-files-truncated" data-part="manager-node-files-notice">{manager.nodeFilesTruncated(entries.length)}</p>
        {/if}
    {/if}
    {#each lines as result}
        <p class="text-sm {result.warn ? 'text-draculared' : 'text-textcolor2'}" data-testid="manager-node-files-result" data-part="manager-node-files-notice">{#each result.parts as part}{#if part.path}<bdi class="font-mono break-all">{part.text}</bdi>{:else}{part.text}{/if}{/each}</p>
    {/each}
</div>
