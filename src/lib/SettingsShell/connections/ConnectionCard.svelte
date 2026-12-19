<script module lang="ts">
    import { CloudIcon, HouseIcon, PlugIcon, RouteIcon, ServerIcon } from '@lucide/svelte'
    import { language } from '../../../lang'
    import { fillLang } from '../../../lang/fill'
    import { providerLabel, type Connection } from '../../../ts/connections/connections'
    import type { ConnectionUsers } from '../../../ts/connections/connectionUsers'
    import type { KeyHint } from '../../../ts/connections/connectionHint'
    import type { TestOutcome } from '../../../ts/connections/connectionTest'
    import { catalogEntry, type ProviderIcon } from '../../../ts/connections/providerCatalog'

    const PROVIDER_ICONS: Record<ProviderIcon, typeof CloudIcon> = {
        cloud: CloudIcon,
        route: RouteIcon,
        house: HouseIcon,
        server: ServerIcon,
        plug: PlugIcon,
    }

    /** The icon of a connection's provider; a custom connection has no catalog entry and reads as a server. */
    export function providerIconOf(conn: Connection): typeof CloudIcon {
        return PROVIDER_ICONS[catalogEntry(conn.provider)?.icon ?? 'server']
    }

    /** What the key chip shows: only a tail, a whole `${NAME}` reference or a bare mask; empty for no key. */
    export function hintChipText(hint: KeyHint): string {
        if (hint.kind === 'none' || hint.kind === 'unavailable' || hint.kind === 'reentry') return ''
        const base = hint.kind === 'ref' ? hint.text : `••••${hint.tail === '' ? '' : ' ' + hint.tail}`
        const count = hint.count ?? 1
        return count > 1 ? `${base} · ${fillLang(language.connectionsKeyCount, { n: count })}` : base
    }

    /** The alert line of a key that is not shown as a chip; `missing` is what a blank key says. Empty when the chip speaks. */
    export function keyStateText(hint: KeyHint, needsKey: boolean, missing: string): string {
        if (needsKey) return language.connectionsKeyAgain
        if (hint.kind === 'unavailable') return language.vaultKeyTemporarilyUnavailableHint
        if (hint.kind === 'reentry') return language.vaultNeedsReentryLabel
        return hint.kind === 'none' ? missing : ''
    }

    /** The one-line text of a test result. */
    export function testResultText(result: TestOutcome): string {
        switch (result.kind) {
            case 'ok': return result.models === null
                ? fillLang(language.connectionsTestOkPlain, { ms: result.ms })
                : fillLang(language.connectionsTestOk, { n: result.models, ms: result.ms })
            case 'badKey': return language.connectionsTestBadKey
            case 'rateLimited': return language.connectionsTestRate
            case 'unreachable': return language.connectionsTestUnreachable
            default: return language.connectionsTestUnsupported
        }
    }

    /** The used-by line; empty when nothing countable is known (a provider in use). */
    export function usedByText(conn: Connection, users: ConnectionUsers): string {
        if (users.kind === 'presets') {
            const parts: string[] = []
            if (users.working) parts.push(language.connectionsUsedByCurrent)
            if (users.presets.length > 0) parts.push(language.connectionsUsedByPresets(users.presets.length))
            if (users.taskPresets.length > 0) parts.push(language.connectionsUsedByTaskPresets(users.taskPresets.length))
            return parts.length > 0 ? parts.join(' · ') : language.connectionsNotUsed
        }
        if (users.kind === 'models') {
            const parts: string[] = []
            if (users.models.length > 0) parts.push(language.connectionsUsedByModels(users.models.length))
            if (users.taskPresets.length > 0) parts.push(language.connectionsUsedByTaskPresets(users.taskPresets.length))
            return parts.length > 0 ? parts.join(' · ') : language.connectionsNotUsed
        }
        if (users.kind === 'shadowed') {
            return fillLang(language.connectionsShadowed, { provider: providerLabel(conn.provider) })
        }
        return ''
    }
</script>

<script lang="ts">
    import { CircleAlertIcon, KeyRoundIcon, VariableIcon } from '@lucide/svelte'
    import { rememberedTest, testStamp } from '../../../ts/connections/connectionTestMemory'

    interface Props {
        conn: Connection
        hint: KeyHint
        users: ConnectionUsers
        /** True for a connection an undo brought back without its key. */
        needsKey: boolean
        onopen: () => void
    }

    let { conn, hint, users, needsKey, onopen }: Props = $props()

    const Icon = $derived(providerIconOf(conn))
    const usedLine = $derived(usedByText(conn, users))
    const chip = $derived(hintChipText(hint))
    const reason = $derived(keyStateText(hint, needsKey, language.connectionsKeyMissingReason))
    const tested = $derived(rememberedTest(conn.id, testStamp(conn.url, JSON.stringify(hint))))
</script>

<li class="rounded-md border border-(--settings-border-subtle) bg-(--settings-panel) min-w-0" data-part="settings-connection-card">
    <button
        type="button"
        class="flex w-full items-start gap-3 min-h-11 p-3 rounded-md text-left text-(--settings-text) risu-focus-ring active:bg-(--settings-hover)"
        data-connection-open={conn.id}
        onclick={onopen}
    >
        <Icon class="shrink-0 mt-0.5 text-(--settings-text-2)" size={20} aria-hidden="true" />
        <span class="flex flex-col gap-1 min-w-0 grow">
            <span class="font-semibold truncate" data-part="settings-connection-name">{conn.name}</span>
            <span class="text-sm text-(--settings-text-2) truncate">{providerLabel(conn.provider)}</span>
            {#if usedLine !== ''}
                <span class="text-xs text-(--settings-text-2)" data-part="settings-connection-used">{usedLine}</span>
            {/if}
            {#if chip !== ''}
                <span class="inline-flex items-center gap-1 self-start max-w-full px-3 py-1 rounded-full bg-(--settings-raised) text-(--settings-text) text-sm font-mono" data-part="settings-connection-chip">
                    {#if hint.kind === 'ref'}
                        <VariableIcon class="shrink-0" size={14} aria-hidden="true" />
                    {:else}
                        <KeyRoundIcon class="shrink-0" size={14} aria-hidden="true" />
                    {/if}
                    <span class="truncate">{chip}</span>
                </span>
            {/if}
            {#if tested}
                <span class="text-xs {tested.kind === 'ok' ? 'text-(--settings-text-2)' : 'text-(--settings-danger)'}" data-part="settings-connection-tested">{testResultText(tested)}</span>
            {/if}
            {#if reason !== ''}
                <span class="flex items-center gap-1 text-sm text-(--settings-danger)" data-part="settings-connection-alert">
                    <CircleAlertIcon class="shrink-0" size={14} aria-hidden="true" />
                    <span>{reason}</span>
                </span>
            {/if}
        </span>
    </button>
</li>
