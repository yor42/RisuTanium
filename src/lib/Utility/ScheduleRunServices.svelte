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

    /** Whether the library holds this pick's server as a local program. A deleted record, or a list that cannot be read, says no. */
    export function isProgramPick(stored: unknown, pick: ScheduleServicePick): boolean {
        return Array.isArray(stored) && (stored as unknown[]).some((entry) => {
            if (typeof entry !== 'object' || entry === null) {
                return false
            }
            const { id, kind } = entry as { id?: unknown, kind?: unknown }
            return id === pick.id && kind === 'stdio'
        })
    }
</script>

<script lang="ts">
    import { language } from 'src/lang'
    import { connectionHasKey } from 'src/ts/connections/keyAccess'
    import { escapeBidiControls } from 'src/ts/process/mcp/bidiEscape'
    import { defHash } from 'src/ts/process/mcp/library/mcpServerHash'
    import { oauthBoundShape, readServerList, vaultCarriers, type McpServerRecord } from 'src/ts/process/mcp/library/mcpServerRecord'
    import type { NodeOwnList } from 'src/ts/process/mcp/nodePrograms'
    import { programDetailLines } from 'src/ts/process/mcp/stdioSpec'
    import { DBState } from 'src/ts/stores.svelte'
    import { rowRunState } from './mcpServerRows'

    interface Props {
        /** Which of the library's servers are listed: online ones, or local programs. */
        kind: 'http' | 'stdio'
        /** The ticked servers, each with the definition hash of the row the person ticked. */
        picks: ScheduleServicePick[]
        /** Whether the server lets library requests reach private addresses. */
        privateAllowed: boolean
        /** On the desktop app a private address is judged per server, and `privateAllowed` is not read. */
        desktop?: boolean
        /** Whether this list is one of two, so it counts only the picks of its own kind. */
        split?: boolean
        /** The id of the text that says what a ticked server may do. */
        describedBy: string
    }
    let { kind, picks = $bindable(), privateAllowed, desktop = false, split = false, describedBy }: Props = $props()

    const uid = $props.id()
    // The test ids of a list and of its rows name the kind it shows.
    const block = $derived(kind === 'stdio' ? 'programs' : 'services')
    const item = $derived(kind === 'stdio' ? 'program' : 'server')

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
        /** A local program: its command as stored, and the lines that show what starts. Null for an online server. */
        program: { command: string, lines: string[] } | null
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
            program: null,
        }
    }

    /** A local program's row. A secret environment entry is shown by its name only. */
    function programRowOf(record: McpServerRecord): ServerRow {
        const command = record.stdio?.command ?? ''
        const secrets = (record.secrets ?? []).filter((slot) => slot.use === 'env')
        return {
            id: record.id,
            hash: defHash(record),
            name: escapeBidiControls(record.name),
            host: '',
            signInNeeded: false,
            keyMissing: secrets.some((slot) => !holdsKey(slot.id)),
            privateBlocked: false,
            lanUrl: null,
            plainHttp: false,
            program: {
                command,
                lines: programDetailLines({ command, args: record.stdio?.args ?? [], plainEnv: record.stdio?.env ?? [], secretNames: secrets.map((slot) => slot.slot) }),
            },
        }
    }

    const list = $derived(readServerList(DBState.db.utilityMcpServers))
    const rows = $derived(list.ok
        ? list.entries.flatMap((entry) => entry.read.ok && !entry.shared && entry.read.record.kind === kind
            ? [kind === 'stdio' ? programRowOf(entry.read.record) : rowOf(entry.read.record)]
            : [])
        : [])

    // Whether each program is built in or in "Own programs", as a run asks before it starts one. A server has its own list.
    let listedAnswers = $state<Record<string, boolean>>({})
    // The server's list is read once for the life of the list.
    let serverOwn: Promise<NodeOwnList> | null = null

    async function serverListed(commands: readonly string[]): Promise<Array<readonly [string, boolean]>> {
        const [{ nodeListOwnPrograms }, { isBuiltinProgram }] = await Promise.all([
            import('src/ts/process/mcp/nodePrograms'), import('src/ts/process/mcp/ownPrograms'),
        ])
        serverOwn ??= nodeListOwnPrograms()
        const own = await serverOwn
        const programs = own.state === 'loaded' ? own.programs : []
        return commands.map((command) => [command, isBuiltinProgram(command) || programs.includes(command)] as const)
    }

    $effect(() => {
        const asked = [...new Set(rows.flatMap((row) => row.program === null ? [] : [row.program.command]))]
        if (asked.length === 0) {
            return
        }
        let current = true
        const answers = desktop
            ? import('src/ts/process/mcp/ownPrograms')
                .then(async ({ programListed }) => await Promise.all(asked.map(async (command) => [command, await programListed(command)] as const)))
            : serverListed(asked)
        void answers
            .then((found) => {
                if (current) {
                    listedAnswers = Object.fromEntries(found)
                }
            }).catch((caught) => {
                console.error('Scheduled runs: The card could not read the list of own programs:', caught)
            })
        return () => { current = false }
    })

    // Until the list answered, a program shows no line. The tick is never blocked.
    const notListed = (row: ServerRow): boolean => row.program !== null && listedAnswers[row.program.command] === false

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

    // Where there are two lists each counts the picks of its own kind, and a deleted server's pick counts among the online ones.
    // A single list counts every pick.
    const ownPicks = $derived(split
        ? picks.filter((pick) => isProgramPick(DBState.db.utilityMcpServers, pick) === (kind === 'stdio'))
        : picks)
    const deletedCount = $derived(ownPicks.length - keptPicks(DBState.db.utilityMcpServers, ownPicks).length)
    const hiddenCount = $derived(list.ok
        ? keptPicks(DBState.db.utilityMcpServers, ownPicks).filter((pick) => !rows.some((row) => row.id === pick.id)).length
        : 0)
    const nothingTicked = $derived(hiddenCount === 0 && !rows.some((row) => isTicked(row) || isChanged(row)))

    function toggle(row: ServerRow, on: boolean): void {
        const others = picks.filter((pick) => pick.id !== row.id)
        picks = on ? [...others, { id: row.id, hash: row.hash }] : others
    }
</script>

<div class="flex flex-col gap-1" role="group" aria-label={kind === 'stdio' ? language.scheduledRuns.cardProgramsLabel : language.scheduledRuns.cardExternalServers} aria-describedby={describedBy}>
    {#if !list.ok}
        <p class="text-sm text-draculared" data-testid="schedule-run-{block}-unreadable">{language.scheduledRuns.cardExternalListUnreadable}</p>
    {:else if rows.length === 0}
        <p class="text-sm text-textcolor2" data-testid="schedule-run-{block}-empty">{kind === 'stdio' ? language.scheduledRuns.cardProgramsEmpty : language.scheduledRuns.cardExternalNoServers}</p>
    {:else}
        <ul class="flex flex-col gap-1">
            {#each rows as row, index (row.id)}
                {@const ticked = isTicked(row)}
                {@const changed = isChanged(row)}
                {@const blocked = row.privateBlocked || lanBlocked(row)}
                {@const unlisted = notListed(row)}
                {@const noteIds = [
                    row.program === null ? `${uid}-${index}-host` : `${uid}-${index}-program`,
                    row.signInNeeded ? `${uid}-${index}-signin` : '',
                    changed ? `${uid}-${index}-changed` : '',
                    row.keyMissing ? `${uid}-${index}-key` : '',
                    blocked ? `${uid}-${index}-private` : '',
                    unlisted ? `${uid}-${index}-unlisted` : '',
                ].filter((id) => id !== '').join(' ')}
                <li class="flex flex-col" data-testid="schedule-run-{item}">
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
                            <span class="break-words text-textcolor" data-testid="schedule-run-{item}-name">{row.name}</span>
                            {#if row.program === null}
                                <span id="{uid}-{index}-host" class="break-all text-sm text-textcolor2" data-testid="schedule-run-server-host">{row.host}</span>
                            {:else}
                                <span id="{uid}-{index}-program" class="flex flex-col text-sm text-textcolor2">
                                    {#each row.program.lines as line, at (at)}
                                        <span class="whitespace-pre-wrap [overflow-wrap:anywhere]" data-testid="schedule-run-program-line">{line}</span>
                                    {/each}
                                </span>
                            {/if}
                        </span>
                    </label>
                    {#if row.signInNeeded}
                        <span id="{uid}-{index}-signin" class="text-sm text-textcolor2" data-testid="schedule-run-server-signin">{language.scheduledRuns.cardExternalSignIn}</span>
                    {/if}
                    {#if changed}
                        <span id="{uid}-{index}-changed" class="text-sm text-draculared" data-testid="schedule-run-{item}-changed">{language.scheduledRuns.cardExternalChanged}</span>
                    {/if}
                    {#if row.keyMissing}
                        <span id="{uid}-{index}-key" class="text-sm text-draculared" data-testid="schedule-run-{item}-key">{language.scheduledRuns.cardExternalKeyMissing}</span>
                    {/if}
                    {#if unlisted}
                        <span id="{uid}-{index}-unlisted" class="text-sm text-draculared" data-testid="schedule-run-program-unlisted">{language.scheduledRuns.cardProgramsNotListed}</span>
                    {/if}
                    {#if blocked}
                        <span id="{uid}-{index}-private" class="text-sm text-draculared" data-testid="schedule-run-server-private">{row.plainHttp ? language.utility.servers.workspace.run.needsConsent : desktop ? language.scheduledRuns.cardExternalPrivateDesktop : language.scheduledRuns.cardExternalPrivate}</span>
                    {/if}
                </li>
            {/each}
        </ul>
        {#if nothingTicked}
            <p class="text-sm text-textcolor2" data-testid="schedule-run-{block}-none">{kind === 'stdio' ? language.scheduledRuns.cardProgramsNoneTicked : language.scheduledRuns.cardExternalNoneTicked}</p>
        {/if}
    {/if}
    {#if deletedCount > 0}
        <p class="text-sm text-draculared" data-testid="schedule-run-{block}-deleted">{language.scheduledRuns.cardExternalDeleted(deletedCount)}</p>
    {/if}
    {#if hiddenCount > 0}
        <p class="text-sm text-draculared" data-testid="schedule-run-{block}-hidden">{kind === 'stdio' ? language.scheduledRuns.cardProgramsHidden(hiddenCount) : language.scheduledRuns.cardExternalHidden(hiddenCount)}</p>
    {/if}
</div>
