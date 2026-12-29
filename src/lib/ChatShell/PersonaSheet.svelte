<script lang="ts">
    import { flushSync, onDestroy, tick } from 'svelte'
    import CheckIcon from '@lucide/svelte/icons/check'
    import { DBState, selIdState } from '../../ts/stores.svelte'
    import { language } from '../../lang'
    import type { CharImageLookups } from '../../ts/media/charImageLookups'
    import { warnOnReject } from '../../ts/warnOnReject'
    import { personaRenderKeys, shownPersonaName } from '../../ts/personaList'
    import { createWindowHost } from '../../ts/windowing/windowHost.svelte'
    import { openPersonaSettings } from '../UI/Home/homeEmptyActions'
    import WindowedSegment from '../UI/Windowed/WindowedSegment.svelte'
    import ShellSheet from './ShellSheet.svelte'

    interface Props {
        open: boolean
        opener: HTMLElement | null
        background: readonly HTMLElement[]
        // Set when the picker opens over another sheet, so everything beside its own layer, that sheet included, is inert.
        inertOutside?: boolean
        // `dropup` is the composer tab's menu: it hangs above the opener at every width and ends with the Persona settings entry.
        variant?: 'sheet' | 'dropup'
        onclose: () => void
    }

    let { open, opener, background, inertOutside = false, variant = 'sheet', onclose }: Props = $props()
    let character = $derived(DBState.db.characters[selIdState.selId])
    let chat = $derived(character?.chats?.[character.chatPage])
    let personas = $derived(DBState.db.personas ?? [])
    let rowKeys = $derived(personaRenderKeys(personas))
    let indexByKey = $derived(new Map(rowKeys.map((key, index) => [key, index])))
    // Exactly one menu entry is checked: the bound persona while it still exists, otherwise the default entry.
    let boundKey = $derived(chat?.bindedPersona ? rowKeys[personas.findIndex((persona) => persona.id === chat.bindedPersona)] ?? null : null)

    // Only the persona rows near the view are mounted; the sheet itself scrolls. Kept mounted wherever the view is: the chosen
    // row, which takes the focus when the picker opens, the row the arrow keys go to, and in the dialog the last row, because
    // Shift+Tab from the first control wraps to the last one in the page.
    const ROW_FALLBACK_PX = 44
    let listRoot = $state<HTMLElement | null>(null)
    const windowHost = createWindowHost({ root: () => listRoot })
    onDestroy(() => windowHost.dispose())
    let aimedKey = $state<string | null>(null)
    let pinned = $derived([boundKey, aimedKey, variant === 'sheet' ? rowKeys.at(-1) : null].filter((key): key is string => typeof key === 'string'))

    // Rows read their images only while they are mounted (the sheet renders nothing while it is closed), and the image module loads on the first row that has one.
    // The holds end with the component (ChatShell unmount), not when the sheet closes.
    let lookups: CharImageLookups | null = null
    let gone = false
    onDestroy(() => { gone = true; lookups?.dispose() })
    function avatarCss(slot: string, icon: string): Promise<string | null> {
        return import('../../ts/media/charImageLookups').then(({ createCharImageLookups }) => {
            if (gone) return null
            lookups ??= createCharImageLookups()
            // Every row of the sheet is a list row: small icons that together pass the budget still wait in the queue.
            return lookups.get(slot, icon, 'css', { everySize: true })
        })
    }
    const initialOf = (name: string): string => Array.from(name.trim())[0]?.toUpperCase() ?? ''

    function choose(id: string | null): void {
        if (!chat) return
        chat.bindedPersona = id ?? ''
        onclose()
    }

    // Close first so focus is back on the tab before Settings records its origin.
    function openSettings(): void {
        onclose()
        void tick().then(openPersonaSettings)
    }

    // The menu's entries by place: 0 is the default entry, then every persona whether it is mounted or not, then Persona settings.
    let entryCount = $derived(rowKeys.length + 2)
    let defaultEntry = $state<HTMLElement>()
    let settingsEntry = $state<HTMLElement>()

    function focusedEntry(): number {
        const active = document.activeElement
        if (active === defaultEntry) return 0
        if (active === settingsEntry) return entryCount - 1
        const key = active?.closest('[data-window-key]')?.getAttribute('data-window-key')
        const index = key ? indexByKey.get(key) : undefined
        return index === undefined ? -1 : index + 1
    }

    function menuKey(event: KeyboardEvent): void {
        const at = focusedEntry()
        let next = at
        if (event.key === 'ArrowDown') next = (at + 1) % entryCount
        else if (event.key === 'ArrowUp') next = (at - 1 + entryCount) % entryCount
        else if (event.key === 'Home') next = 0
        else if (event.key === 'End') next = entryCount - 1
        else return
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        if (next === 0) defaultEntry?.focus()
        else if (next === entryCount - 1) settingsEntry?.focus()
        else {
            // The pin mounts the row in this flush, so a held key never finds the focus one step behind.
            const key = rowKeys[next - 1]
            aimedKey = key
            flushSync()
            windowHost.elementOf(key)?.querySelector<HTMLElement>('button')?.focus()
        }
    }
</script>

{#snippet avatar(css: string | null, name: string)}
    <span class="avatar" data-round={DBState.db.roundIcons ? '' : undefined} data-initial={css ? undefined : initialOf(name)} style={css ?? undefined} aria-hidden="true"></span>
{/snippet}

<!-- The mark and the avatar are decoration: the checked state stays on the row's aria-checked or aria-pressed. -->
{#snippet row(name: string, slot: string, icon: string, checked: boolean, isDefault: boolean)}
    {#if icon === ''}
        {@render avatar(null, name)}
    {:else}
        {#await warnOnReject('PersonaSheet: persona icon rejected', avatarCss(slot, icon))}
            {@render avatar(null, name)}
        {:then css}
            {@render avatar(css, name)}
        {:catch}
            {@render avatar(null, name)}
        {/await}
    {/if}
    <span class="text"><span>{name}</span>{#if isDefault}<span class="note">{language.chatShellPersonaDefault}</span>{/if}</span>
    {#if checked}<CheckIcon aria-hidden="true" />{/if}
{/snippet}

{#if variant === 'dropup'}
    <ShellSheet {open} kind="menu" mode="wide-menu" placement="above" label={language.chatShellChoosePersona} {opener} {background} {inertOutside} {onclose}>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div role="none" onkeydown={menuKey}>
            <button bind:this={defaultEntry} role="menuitemradio" data-part="chat-sheet-item" data-kind="button" data-sheet-initial={boundKey === null ? '' : undefined} aria-setsize={entryCount} aria-posinset={1} aria-checked={boundKey === null} onclick={() => choose(null)}>{@render row(DBState.db.username, 'user', DBState.db.userIcon ?? '', boundKey === null, true)}</button>
            <!-- The list elements have no role of their own here, so the entries stay direct children of the menu. -->
            <div role="none" bind:this={listRoot}>
                <WindowedSegment host={windowHost} tag="ul" role="none" class="flex flex-col list-none p-0 m-0" keys={rowKeys} height={{ fallback: ROW_FALLBACK_PX }} {pinned} item={menuRow} />
            </div>
            <button bind:this={settingsEntry} role="menuitem" data-part="chat-persona-settings" data-kind="button" aria-setsize={entryCount} aria-posinset={entryCount} onclick={openSettings}>
                {language.chatShellPersonaSettings}
            </button>
        </div>
    </ShellSheet>
{:else}
    <ShellSheet {open} kind="sheet" mode={typeof window !== 'undefined' && window.innerWidth >= 900 ? 'wide-menu' : 'bottom'} label={language.chatShellChoosePersona} {opener} {background} {inertOutside} {onclose}>
        <h2 data-part="chat-sheet-title">{language.chatShellChoosePersona}</h2>
        <button data-part="chat-sheet-item" data-kind="button" data-sheet-initial={boundKey === null ? '' : undefined} aria-pressed={!chat?.bindedPersona} onclick={() => choose(null)}>{@render row(DBState.db.username, 'user', DBState.db.userIcon ?? '', !chat?.bindedPersona, true)}</button>
        <div bind:this={listRoot}>
            <WindowedSegment host={windowHost} tag="ul" class="flex flex-col list-none p-0 m-0" keys={rowKeys} height={{ fallback: ROW_FALLBACK_PX }} {pinned} item={sheetRow} />
        </div>
    </ShellSheet>
{/if}

{#snippet menuRow(key: string, index: number)}
    {@const persona = personas[index]}
    {#if persona}
        <button role="menuitemradio" data-part="chat-sheet-item" data-kind="button" data-sheet-initial={boundKey === key ? '' : undefined} aria-setsize={entryCount} aria-posinset={index + 2} aria-checked={boundKey === key} onclick={() => choose(persona.id)}>{@render row(shownPersonaName(DBState.db, index), 'persona:' + index, persona.icon ?? '', boundKey === key, false)}</button>
    {/if}
{/snippet}

{#snippet sheetRow(key: string, index: number)}
    {@const persona = personas[index]}
    {#if persona}
        <button data-part="chat-sheet-item" data-kind="button" data-sheet-initial={boundKey === key ? '' : undefined} aria-pressed={boundKey === key} onclick={() => choose(persona.id)}>{@render row(shownPersonaName(DBState.db, index), 'persona:' + index, persona.icon ?? '', boundKey === key, false)}</button>
    {/if}
{/snippet}

<style>
    [data-part="chat-sheet-title"] { margin: 0 0 var(--space-7); font-size: var(--font-size-xl); }
    [data-part="chat-sheet-item"] > .text { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
    [data-part="chat-sheet-item"] .note { font-size: var(--font-size-xs); color: var(--nexus-text-secondary); }
    [data-part="chat-sheet-item"] .avatar { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--size-avatar-sm); height: var(--size-avatar-sm); border-radius: var(--radius-4); background-color: var(--nexus-surface-raised); background-size: cover; background-position: center; }
    [data-part="chat-sheet-item"] .avatar[data-round] { border-radius: var(--radius-circle); }
    [data-part="chat-sheet-item"] .avatar[data-initial]::before { content: attr(data-initial); font-size: var(--font-size-xs); }
    [data-part="chat-sheet-item"] :global(svg) { flex: none; width: calc(var(--icon-size-sm) * var(--icon-scale)); height: calc(var(--icon-size-sm) * var(--icon-scale)); stroke-width: var(--icon-stroke); color: var(--nexus-accent); }
    [data-part="chat-sheet-item"] { display: flex; align-items: center; gap: var(--space-7); }
    [data-part="chat-persona-settings"] { display: block; }
    [data-part="chat-sheet-item"], [data-part="chat-persona-settings"] { width: 100%; min-height: var(--size-touch); padding: var(--space-7) var(--space-10); text-align: left; color: var(--nexus-text); border-bottom: 1px solid var(--nexus-edge); }
    [data-part="chat-sheet-item"][aria-pressed="true"], [data-part="chat-sheet-item"][aria-checked="true"] { background: var(--nexus-surface-raised); }
    [role="menuitemradio"], [data-part="chat-persona-settings"] { white-space: normal; overflow-wrap: anywhere; text-align: start; }
</style>
