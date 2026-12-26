<script lang="ts">
    import { tick } from 'svelte'
    import { language } from 'src/lang'
    import { readGrantsOf, removeReadGrant, type ReadGrantsView } from 'src/ts/process/mcp/appdata/appDataReadGrants'
    import { DBState } from 'src/ts/stores.svelte'

    interface Props {
        assistantId: string
        /** Only the entries made under this reads epoch are listed: the others no longer count. */
        readsEpoch: string
        /** The detail's busy flag (a delete is running): every Remove stays off. */
        disabled?: boolean
    }

    let { assistantId, readsEpoch, disabled = false }: Props = $props()

    const text = $derived(language.utility.manager.readGrants)
    // Which assistant and epoch a read or a failure belongs to; one made for another is never shown.
    const key = $derived(JSON.stringify([assistantId, readsEpoch]))
    let loaded = $state.raw<{ key: string, view: ReadGrantsView } | null>(null)
    let failed = $state<{ key: string, chaId: string } | null>(null)
    let removing = $state(false)
    let section = $state<HTMLElement>()
    let heading = $state<HTMLElement>()
    // Only the newest read may land, so a slow older one never brings a removed row back.
    let newest = 0

    const shown = $derived(loaded !== null && loaded.key === key ? loaded.view : null)
    const rows = $derived(shown === null ? [] : Array.from(shown.entries, ([chaId, at]) => ({ chaId, at, name: nameOf(chaId) })))

    $effect(() => {
        void load()
    })

    async function load(): Promise<void> {
        const read = ++newest
        const asked = key
        const view = await readGrantsOf(assistantId, readsEpoch)
        if (read === newest) loaded = { key: asked, view }
    }

    function nameOf(chaId: string): string {
        return DBState.db.characters?.find((character) => character?.chaId === chaId)?.name || language.errors.coldStorageUnknownCharacterName
    }

    /** Focus goes to the Remove now at the removed row's place, else the one before it, else the heading. */
    function focusAfterRemoval(index: number): void {
        const active = document.activeElement
        // Focus that the person has moved elsewhere in the meantime stays there.
        if (active !== null && active !== document.body && section?.contains(active) !== true) return
        const buttons = section?.querySelectorAll('button')
        const next = buttons?.[index] ?? buttons?.[buttons.length - 1] ?? heading
        next?.focus()
    }

    async function remove(chaId: string, index: number): Promise<void> {
        if (disabled || removing) return
        removing = true
        failed = null
        const asked = key
        try {
            if (!(await removeReadGrant(assistantId, chaId))) {
                failed = { key: asked, chaId }
                return
            }
            if (asked !== key) return
            await load()
            await tick()
            focusAfterRemoval(index)
        } finally {
            removing = false
        }
    }
</script>

<div bind:this={section} class="flex flex-col gap-2" data-testid="manager-read-grants" data-part="manager-read-grants">
    <h3 bind:this={heading} tabindex="-1" class="risu-focus-ring font-bold text-textcolor" aria-busy={shown === null} data-testid="manager-read-grants-heading" data-part="manager-read-grants-heading">{text.heading}</h3>
    {#if shown !== null}
        {#if shown.state === 'unreadable'}
            <p class="text-sm text-textcolor2 [overflow-wrap:anywhere]" data-testid="manager-read-grants-unreadable" data-part="manager-read-grants-note">{text.unreadable}</p>
        {:else if rows.length === 0}
            <p class="text-sm text-textcolor2" data-testid="manager-read-grants-empty" data-part="manager-read-grants-note">{text.empty}</p>
        {:else}
            <ul class="flex flex-col gap-2">
                {#each rows as row, index (row.chaId)}
                    <li class="flex flex-col gap-2 rounded-md border border-darkborderc bg-darkbg p-3" data-testid="manager-read-grant-row" data-part="manager-read-grant-row">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                            <div class="flex min-w-0 flex-col">
                                <bdi class="font-bold text-textcolor [overflow-wrap:anywhere]" data-testid="manager-read-grant-name">{row.name}</bdi>
                                <span class="text-sm text-textcolor2" data-testid="manager-read-grant-date">{language.utility.toolGrants.grantedOn(new Date(row.at).toLocaleDateString())}</span>
                            </div>
                            <button
                                type="button"
                                class="risu-focus-ring min-h-11 min-w-11 rounded-md border border-darkborderc bg-darkbg px-3 py-2 text-textcolor hover:bg-selected/30 disabled:opacity-50 aria-disabled:opacity-50"
                                {disabled}
                                aria-disabled={removing}
                                aria-label={language.utility.manager.folders.removeFor(row.name)}
                                onclick={() => remove(row.chaId, index)}
                            >{language.utility.manager.folders.remove}</button>
                        </div>
                        {#if failed !== null && failed.key === key && failed.chaId === row.chaId}
                            <p class="rounded-md border border-draculared p-2 text-draculared" role="alert" data-testid="manager-read-grant-failed" data-part="manager-alert">{text.removeFailed}</p>
                        {/if}
                    </li>
                {/each}
            </ul>
        {/if}
    {/if}
</div>
