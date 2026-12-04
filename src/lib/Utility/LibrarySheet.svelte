<script lang="ts">
    import { language } from 'src/lang'
    import { bundledFor } from 'src/ts/skills/registry'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import { readLibraryList } from 'src/ts/process/utility/library/libraryRecord'
    import {
        enableSkill,
        readWorkspaceConfig,
        type ConfigRefusal,
        type SkillRefInput,
    } from 'src/ts/process/utility/workspace/workspaceConfig'
    import { DBState } from 'src/ts/stores.svelte'
    import Button from '../UI/GUI/Button.svelte'

    interface Props {
        workspaceId: string
        onclose: () => void
    }

    let { workspaceId, onclose }: Props = $props()

    const text = $derived(language.utility.library)
    let notice = $state('')

    const stored = $derived(DBState.db.utilityWorkspaces?.find((workspace) => workspace.id === workspaceId))
    const config = $derived(readWorkspaceConfig(stored?.config))
    const library = $derived(readLibraryList(DBState.db.utilityLibrary))
    const bundled = $derived(bundledFor('workspace'))

    interface Row {
        key: string
        name: string
        description: string
        version: string | undefined
        tag: string
        input: SkillRefInput
    }

    const rows = $derived.by((): Row[] => {
        const found: Row[] = bundled.map((skill) => ({
            key: `bundled:${skill.name}`,
            name: skill.name,
            description: skill.description,
            version: skill.version,
            tag: text.sheet.bundledTag,
            input: { src: 'bundled', id: skill.name, hash: skill.hash, ...(skill.version === undefined ? {} : { version: skill.version }) },
        }))
        if (library.ok) {
            for (const entry of library.entries) {
                if (entry.read.ok) {
                    const record = entry.read.record
                    found.push({
                        key: `user:${record.id}`,
                        name: record.name,
                        description: record.description,
                        version: record.version,
                        tag: text.sheet.libraryTag,
                        input: { src: 'user', id: record.id, hash: record.hash, ...(record.version === undefined ? {} : { version: record.version }) },
                    })
                }
            }
        }
        return found
    })
    const unreadableCount = $derived(library.ok ? library.entries.filter((entry) => !entry.read.ok).length : 0)

    function isAdded(row: Row): boolean {
        return config.ok && config.config.refs.some((item) => item.ref !== null && item.ref.src === row.input.src && item.ref.id === row.input.id)
    }

    function refusalText(reason: ConfigRefusal): string {
        return text.skills.refusal[reason]
    }

    function add(row: Row) {
        const result = enableSkill(workspaceId, row.input)
        notice = result.ok === false ? refusalText(result.reason) : ''
    }
</script>

<div class="flex flex-col gap-3 rounded-md border border-darkborderc bg-bgcolor p-4" data-testid="library-sheet">
    <h3 class="font-bold">{text.sheet.heading}</h3>
    <p class="text-sm text-textcolor2">{text.sheet.intro}</p>
    {#if !library.ok}
        <p class="text-sm text-draculared" role="alert" data-testid="library-sheet-unreadable-list">{text.sheet.listUnreadable}</p>
    {/if}
    {#if !config.ok}
        <p class="text-sm text-draculared" role="alert" data-testid="library-sheet-config-unreadable">{text.skills.refusal['config-unreadable']}</p>
    {/if}
    {#if notice}
        <p class="text-sm text-textcolor" role="status" data-testid="library-sheet-notice">{notice}</p>
    {/if}
    {#if rows.length === 0}
        <p class="text-textcolor2" data-testid="library-sheet-empty">{text.sheet.empty}</p>
    {:else}
        <ul class="flex flex-col gap-2" data-testid="library-sheet-list">
            {#each rows as row (row.key)}
                <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc px-3 py-2" data-testid="library-sheet-row">
                    <div class="flex min-w-0 flex-1 flex-col">
                        <span class="break-words font-bold" data-testid="library-sheet-name">{row.name}</span>
                        <span class="text-sm text-textcolor2">{row.tag}{row.version === undefined ? '' : `, ${text.sheet.version(escapeBidiControls(row.version))}`}</span>
                        <span class="break-words text-sm text-textcolor2" data-testid="library-sheet-description">{escapeBidiControls(row.description)}</span>
                    </div>
                    {#if isAdded(row)}
                        <span class="min-h-11 content-center text-sm font-bold text-textcolor2" data-testid="library-sheet-added">{text.sheet.added}</span>
                    {:else}
                        <Button className="min-h-11" disabled={!config.ok} onclick={() => add(row)}>{text.sheet.add}</Button>
                    {/if}
                </li>
            {/each}
        </ul>
    {/if}
    {#if unreadableCount > 0 && library.ok}
        <ul class="flex flex-col gap-2" data-testid="library-sheet-unreadable">
            {#each library.entries.filter((entry) => !entry.read.ok) as entry (entry.index)}
                <li class="rounded-md border border-draculared px-3 py-2 text-sm text-draculared">{text.sheet.needsNewer}</li>
            {/each}
        </ul>
    {/if}
    <div>
        <Button className="min-h-11" styled="outlined" onclick={onclose}>{text.closeLibrary}</Button>
    </div>
</div>
