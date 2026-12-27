<script module lang="ts">
    import type { ScheduleServicePick } from 'src/ts/process/utility/schedules/scheduleState'

    /** The raw ids of a stored server list; null when it is not a list, so nothing can be said to be gone from it. */
    function storedIds(stored: unknown): Set<unknown> | null {
        if (stored === undefined) {
            return new Set()
        }
        if (!Array.isArray(stored)) {
            return null
        }
        return new Set((stored as unknown[]).map((entry) => typeof entry === 'object' && entry !== null ? (entry as { id?: unknown }).id : undefined))
    }

    /** The picks without those whose server the library no longer holds; every pick where the list cannot be read. */
    export function keptPicks(stored: unknown, picks: readonly ScheduleServicePick[]): ScheduleServicePick[] {
        const ids = storedIds(stored)
        return picks.filter((pick) => ids === null || ids.has(pick.id))
    }
</script>

<script lang="ts">
    import { language } from 'src/lang'
    import { connectionHasKey } from 'src/ts/connections/keyAccess'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import { defHash } from 'src/ts/process/mcp/library/mcpServerHash'
    import { oauthBoundShape, readServerList, vaultCarriers, type McpServerRecord } from 'src/ts/process/mcp/library/mcpServerRecord'
    import { DBState } from 'src/ts/stores.svelte'
    import { rowRunState } from './mcpServerRows'

    interface Props {
        /** The ticked servers, each with the definition hash of the row the person ticked. */
        picks: ScheduleServicePick[]
        /** Whether the server lets library requests reach private addresses. */
        privateAllowed: boolean
        /** On the desktop app a private address is judged per server, and `privateAllowed` is not read. */
        desktop?: boolean
        /** The id of the text that says what a ticked server may do. */
        describedBy: string
    }
    let { picks = $bindable(), privateAllowed, desktop = false, describedBy }: Props = $props()

    const uid = $props.id()

    interface ServerRow {
        id: string
        hash: string
        name: string
        host: string
        signInNeeded: boolean
        keyMissing: boolean
        privateBlocked: boolean
        /** On the desktop app, the address when it needs a permission: a private one, or an http host name; else null. */
        lanUrl: string | null
        /** Whether `lanUrl` is an http host name, which only this server's own permission admits, never the app-wide switch. */
        plainHttp: boolean
    }

    /** The host and port of a stored address, and nothing else of it. */
    function hostOf(url: string): string {
        try {
            return new URL(url).host
        } catch {
            return ''
        }
    }

    function holdsKey(slotId: string): boolean {
        const carrier = vaultCarriers(DBState.db).find((candidate) => candidate.id === slotId)
        return carrier !== undefined && connectionHasKey(carrier)
    }

    function rowOf(record: McpServerRecord): ServerRow {
        const keyMissing = (record.secrets ?? []).some((slot) => (slot.use === 'header' || slot.use === 'bearer') && !holdsKey(slot.id))
        const refresh = (record.secrets ?? []).find((slot) => slot.use === 'oauth-refresh')
        const need = desktop ? rowRunState(record, { desktop: true, lanAllowed: false, confirmed: false, hasKey: () => true }) : 'ok'
        const plainHttp = need === 'needsConsent'
        return {
            id: record.id,
            hash: defHash(record),
            name: escapeBidiControls(record.name),
            host: escapeBidiControls(hostOf(record.http?.url ?? '')),
            signInNeeded: oauthBoundShape(record) && (refresh === undefined || !holdsKey(refresh.id)),
            keyMissing,
            privateBlocked: !desktop && rowRunState(record, { desktop: true, lanAllowed: privateAllowed, hasKey: () => true, onNodePage: true }) === 'needsServerLan',
            lanUrl: plainHttp || need === 'needsLan' ? record.http?.url ?? null : null,
            plainHttp,
        }
    }

    const list = $derived(readServerList(DBState.db.utilityMcpServers))
    const rows = $derived(list.ok
        ? list.entries.flatMap((entry) => entry.read.ok && !entry.shared && entry.read.record.kind === 'http' ? [rowOf(entry.read.record)] : [])
        : [])

    const lanKey = (id: string, url: string): string => `${id}\n${url}`
    // Whether each such address is permitted, as the run decides it: this server's own permission, or for a private address the app-wide switch.
    let lanAnswers = $state<Record<string, boolean>>({})

    $effect(() => {
        const asked = rows.flatMap((row) => row.lanUrl === null ? [] : [{ id: row.id, url: row.lanUrl, own: row.plainHttp }])
        if (asked.length === 0) {
            return
        }
        let current = true
        void Promise.all([import('src/ts/network/privateNetworkConsent'), import('src/ts/network/mcpServerNetworkConsent')])
            .then(async ([{ getAllowPrivate }, { hasServerLanConsent }]) => {
                const everywhere = await getAllowPrivate()
                const found = await Promise.all(asked.map(async ({ id, url, own }) => [lanKey(id, url), (everywhere && !own) || await hasServerLanConsent(id, url)] as const))
                if (current) {
                    lanAnswers = Object.fromEntries(found)
                }
            }).catch((caught) => {
                console.error('Scheduled runs: The card could not read the local network permissions:', caught)
            })
        return () => { current = false }
    })

    // Until the permissions answered, such an address shows no line. The tick is never blocked.
    const lanBlocked = (row: ServerRow): boolean => row.lanUrl !== null && lanAnswers[lanKey(row.id, row.lanUrl)] === false

    const pickOf = (id: string): ScheduleServicePick | undefined => picks.find((pick) => pick.id === id)
    // A tick counts for one definition; signing in is no part of it.
    const isTicked = (row: ServerRow): boolean => pickOf(row.id)?.hash === row.hash
    const isChanged = (row: ServerRow): boolean => pickOf(row.id) !== undefined && pickOf(row.id)?.hash !== row.hash

    const deletedCount = $derived(picks.length - keptPicks(DBState.db.utilityMcpServers, picks).length)
    const hiddenCount = $derived(list.ok
        ? keptPicks(DBState.db.utilityMcpServers, picks).filter((pick) => !rows.some((row) => row.id === pick.id)).length
        : 0)
    const nothingTicked = $derived(hiddenCount === 0 && !rows.some((row) => isTicked(row) || isChanged(row)))

    function toggle(row: ServerRow, on: boolean): void {
        const others = picks.filter((pick) => pick.id !== row.id)
        picks = on ? [...others, { id: row.id, hash: row.hash }] : others
    }
</script>

<div class="flex flex-col gap-1" role="group" aria-label={language.scheduledRuns.cardExternalServers} aria-describedby={describedBy}>
    {#if !list.ok}
        <p class="text-sm text-draculared" data-testid="schedule-run-services-unreadable">{language.scheduledRuns.cardExternalListUnreadable}</p>
    {:else if rows.length === 0}
        <p class="text-sm text-textcolor2" data-testid="schedule-run-services-empty">{language.scheduledRuns.cardExternalNoServers}</p>
    {:else}
        <ul class="flex flex-col gap-1">
            {#each rows as row, index (row.id)}
                {@const ticked = isTicked(row)}
                {@const changed = isChanged(row)}
                {@const blocked = row.privateBlocked || lanBlocked(row)}
                {@const noteIds = [
                    `${uid}-${index}-host`,
                    row.signInNeeded ? `${uid}-${index}-signin` : '',
                    changed ? `${uid}-${index}-changed` : '',
                    row.keyMissing ? `${uid}-${index}-key` : '',
                    blocked ? `${uid}-${index}-private` : '',
                ].filter((id) => id !== '').join(' ')}
                <li class="flex flex-col" data-testid="schedule-run-server">
                    <label class="relative flex min-h-11 cursor-pointer items-center gap-2">
                        <input
                            class="peer sr-only"
                            type="checkbox"
                            checked={ticked}
                            aria-label={row.name}
                            aria-describedby={noteIds}
                            onchange={(event) => { toggle(row, event.currentTarget.checked) }}
                        />
                        <span class="flex h-5 w-5 min-w-5 items-center justify-center rounded-md border-2 border-darkborderc risu-focus-ring-peer {ticked ? 'bg-darkborderc' : 'bg-darkbutton'}" aria-hidden="true">
                            {#if ticked}
                                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" class="h-3 w-3 text-textcolor">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/>
                                </svg>
                            {/if}
                        </span>
                        <span class="flex min-w-0 flex-col">
                            <span class="break-words text-textcolor" data-testid="schedule-run-server-name">{row.name}</span>
                            <span id="{uid}-{index}-host" class="break-all text-sm text-textcolor2" data-testid="schedule-run-server-host">{row.host}</span>
                        </span>
                    </label>
                    {#if row.signInNeeded}
                        <span id="{uid}-{index}-signin" class="text-sm text-textcolor2" data-testid="schedule-run-server-signin">{language.scheduledRuns.cardExternalSignIn}</span>
                    {/if}
                    {#if changed}
                        <span id="{uid}-{index}-changed" class="text-sm text-draculared" data-testid="schedule-run-server-changed">{language.scheduledRuns.cardExternalChanged}</span>
                    {/if}
                    {#if row.keyMissing}
                        <span id="{uid}-{index}-key" class="text-sm text-draculared" data-testid="schedule-run-server-key">{language.scheduledRuns.cardExternalKeyMissing}</span>
                    {/if}
                    {#if blocked}
                        <span id="{uid}-{index}-private" class="text-sm text-draculared" data-testid="schedule-run-server-private">{row.plainHttp ? language.utility.servers.workspace.run.needsConsent : desktop ? language.scheduledRuns.cardExternalPrivateDesktop : language.scheduledRuns.cardExternalPrivate}</span>
                    {/if}
                </li>
            {/each}
        </ul>
        {#if nothingTicked}
            <p class="text-sm text-textcolor2" data-testid="schedule-run-services-none">{language.scheduledRuns.cardExternalNoneTicked}</p>
        {/if}
    {/if}
    {#if deletedCount > 0}
        <p class="text-sm text-draculared" data-testid="schedule-run-services-deleted">{language.scheduledRuns.cardExternalDeleted(deletedCount)}</p>
    {/if}
    {#if hiddenCount > 0}
        <p class="text-sm text-draculared" data-testid="schedule-run-services-hidden">{language.scheduledRuns.cardExternalHidden(hiddenCount)}</p>
    {/if}
</div>
