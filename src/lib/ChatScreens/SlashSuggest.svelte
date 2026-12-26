<script lang="ts">
    import { tick } from 'svelte'
    import { language } from '../../lang'
    import { isImeComposing } from '../../ts/ime/compositionGuard'
    import type { CommandSurface } from '../../ts/process/commandRegistry'
    import type { Origin } from '../../ts/process/chatOrigin'
    import type { SlashSources, SlashSuggestResult } from '../../ts/process/slashSuggest'
    import type { triggerscript } from '../../ts/process/triggers'
    import type { Chat } from '../../ts/storage/database.svelte'
    import { DBState } from '../../ts/stores.svelte'
    import { composerWindowFor } from '../../ts/process/generationOwnership.svelte'
    import { registerBackHandler } from '../../ts/backHandlers'
    import { sidebarCoversChat } from '../../ts/sidebarCover'

    // The slash command list of one composer: a listbox above the composer's field that follows the draft and
    // the caret. It opens from the draft value and caret, never from a key press, and writes only through
    // `onaccept` (the composer's own `writeDraft`) when the user accepts a row. A press inside it is prevented so
    // focus stays in the field; the field's blur closes it. The command engine and the module readers load the
    // first time the draft holds a slash, so a composer that never sees one never loads them.
    interface Props {
        area: HTMLTextAreaElement | undefined
        // The draft the field shows.
        text: string
        // A locked draft never opens the list.
        locked: boolean
        surface: CommandSurface
        // The character whose manual triggers `/trigger` lists, and the chat's origin that finds its loaded modules.
        owner: { type?: string, triggerscript?: readonly triggerscript[], chats?: readonly Chat[] } | null | undefined
        origin: Origin | null
        // Value lists beyond the triggers, by source kind; later stages add theirs.
        sources?: SlashSources
        listId: string
        onaccept: (text: string, caret: number) => void
        // Whether the list is showing, and the id of the highlighted row, for the field's aria attributes.
        open?: boolean
        activeId?: string | undefined
    }

    let { area, text, locked, surface, owner, origin, sources = {}, listId, onaccept, open = $bindable(false), activeId = $bindable(undefined) }: Props = $props()

    let caretTick = $state(0)
    let focused = $state(false)
    let dismissedKey = $state<string | null>(null)
    let active = $state(0)

    type Engine = {
        suggest: typeof import('../../ts/process/slashSuggest').suggest
        acceptItem: typeof import('../../ts/process/slashSuggest').acceptItem
        manualTriggerNames: typeof import('../../ts/process/slashSuggest').manualTriggerNames
        activeCustoms: typeof import('../../ts/process/customCommands').activeCustoms
        getModuleTriggers: typeof import('../../ts/process/modules').getModuleTriggers
        createRunSubject: typeof import('../../ts/process/chatOrigin').createRunSubject
        isBusyIn: typeof import('../../ts/process/chatOrigin').isBusyIn
        getModelList: typeof import('../../ts/model/modellist').getModelList
        isArchivedChat: typeof import('../../ts/chatShell/chatListModel').isArchivedChat
    }
    let engine = $state.raw<Engine | null>(null)
    let loading = false

    $effect(() => {
        if (engine || loading || !focused || locked || !text.includes('/')) return
        loading = true
        void Promise.all([
            import('../../ts/process/slashSuggest'),
            import('../../ts/process/modules'),
            import('../../ts/process/chatOrigin'),
            import('../../ts/model/modellist'),
            import('../../ts/chatShell/chatListModel'),
            import('../../ts/process/customCommands'),
        ]).then(([suggestions, modules, chatOrigin, modelList, chatList, customCommands]) => {
            engine = {
                suggest: suggestions.suggest,
                acceptItem: suggestions.acceptItem,
                manualTriggerNames: suggestions.manualTriggerNames,
                activeCustoms: customCommands.activeCustoms,
                getModuleTriggers: modules.getModuleTriggers,
                createRunSubject: chatOrigin.createRunSubject,
                isBusyIn: (target: { chaId: string, chatId?: string }) => chatOrigin.isBusyIn(target),
                getModelList: () => modelList.getModelList(),
                isArchivedChat: (chat: Chat) => chatList.isArchivedChat(chat),
            }
        }, () => { loading = false })
    })

    // Module triggers are read from the modules already loaded; no read starts a load.
    function sourcesOf(loaded: Engine): SlashSources {
        return {
            trigger: () => loaded.manualTriggerNames(owner, () => loaded.getModuleTriggers(origin ? loaded.createRunSubject(origin) : undefined)),
            persona: () => (DBState.db.personas ?? []).map((persona) => persona.name),
            preset: () => (DBState.db.botPresets ?? []).map((preset) => preset.name),
            model: () => loaded.getModelList().map((model) => model.name),
            // A chat still in cold storage is left out: `/chat` refuses it.
            chat: () => (owner?.chats ?? []).filter((chat) => !loaded.isArchivedChat(chat)).map((chat) => chat.name),
            ...sources,
        }
    }

    // The active custom commands of this surface, read when the list is computed so an edit in Settings shows at once.
    function customsOf(loaded: Engine): { name: string, description: string | null }[] {
        return loaded.activeCustoms(DBState.db.slashCommands, surface).flatMap((view) => view.name === null ? [] : [{ name: view.name, description: view.description }])
    }

    function optionId(index: number): string {
        return `${listId}-option-${index}`
    }

    // True while the draft's chat writes a reply or holds an open composer window: `available` dims what cannot start.
    // Only the chat surface has commands that wait for a free chat.
    function busyNow(loaded: Engine): boolean {
        return surface === 'chat' && origin !== null && (loaded.isBusyIn(origin) || composerWindowFor(origin))
    }

    const result: SlashSuggestResult | null = $derived.by(() => {
        void caretTick
        if (!engine || !focused || locked || !area) return null
        return engine.suggest(text, area.selectionStart ?? text.length, surface, sourcesOf(engine), busyNow(engine), customsOf(engine))
    })
    // Esc closes the list until the token it was opened on changes.
    function keyOf(found: SlashSuggestResult, draft: string = text): string {
        return `${found.stage}:${found.from}:${draft.slice(found.from, found.to)}`
    }
    const shown: SlashSuggestResult | null = $derived(result && keyOf(result) !== dismissedKey ? result : null)
    const rowKeys = $derived(shown ? shown.items.map((item) => item.key).join('\n') : '')

    $effect(() => {
        void rowKeys
        active = 0
    })

    $effect(() => {
        open = shown !== null
        activeId = shown ? optionId(active) : undefined
    })

    // Back does what Escape does. It is a plain handler: a blur of the field would already have closed the list.
    const listShown = $derived(shown !== null)
    $effect(() => {
        if (!listShown) return
        const isOpen = (): boolean => shown !== null && !sidebarCoversChat()
        return registerBackHandler(() => {
            if (!shown || !isOpen()) return false
            dismissedKey = keyOf(shown)
            return true
        }, isOpen)
    })

    $effect(() => {
        const field = area
        if (!field) return
        focused = document.activeElement === field
        const moved = (): void => { caretTick++ }
        const focus = (): void => { focused = true; caretTick++ }
        const blur = (): void => { focused = false }
        const selection = (): void => { if (document.activeElement === field) caretTick++ }
        field.addEventListener('input', moved)
        field.addEventListener('keyup', moved)
        field.addEventListener('click', moved)
        field.addEventListener('focus', focus)
        field.addEventListener('blur', blur)
        document.addEventListener('selectionchange', selection)
        return () => {
            field.removeEventListener('input', moved)
            field.removeEventListener('keyup', moved)
            field.removeEventListener('click', moved)
            field.removeEventListener('focus', focus)
            field.removeEventListener('blur', blur)
            document.removeEventListener('selectionchange', selection)
        }
    })

    $effect(() => {
        if (!shown) return
        document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' })
    })

    function accept(index: number): void {
        if (!engine || !shown) return
        const item = shown.items[index]
        if (!item) return
        const next = engine.acceptItem(text, shown, item)
        onaccept(next.text, next.caret)
        // A chosen value ends the list: it stays closed until the token changes. A command opens on its values.
        if (item.kind !== 'command') {
            const after = engine.suggest(next.text, next.caret, surface, sourcesOf(engine), busyNow(engine), customsOf(engine))
            dismissedKey = after ? keyOf(after, next.text) : null
        }
        // The draft lands in the field on the next flush; the caret goes after it. The list then follows the new
        // draft and caret, so a command that takes a value opens on its values.
        void tick().then(() => {
            if (!area) return
            area.setSelectionRange(next.caret, next.caret)
            caretTick++
        })
    }

    /**
     * Handles a key of the field and returns true when the list took it. Nothing is taken during IME composition,
     * while the list is closed, or for a locked draft. Plain Enter is taken only while the typed token is not yet a
     * full command name; Shift+Enter never is.
     */
    export function handleKey(event: KeyboardEvent): boolean {
        if (isImeComposing(event) || locked || !shown) return false
        if (event.ctrlKey || event.altKey || event.metaKey) return false
        const count = shown.items.length
        switch (event.key) {
            case 'ArrowDown':
                active = (active + 1) % count
                break
            case 'ArrowUp':
                active = (active - 1 + count) % count
                break
            case 'Tab':
                if (event.shiftKey) return false
                accept(active)
                break
            case 'Escape':
                dismissedKey = keyOf(shown)
                break
            case 'Enter':
                if (event.shiftKey || shown.fullName) return false
                accept(active)
                break
            default:
                return false
        }
        event.preventDefault()
        return true
    }

    function keepFocus(event: Event): void {
        event.preventDefault()
    }
</script>

{#if shown}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        data-part="chat-slash-list"
        class="absolute inset-x-0 bottom-full z-30 overflow-y-auto rounded border border-darkborderc bg-bgcolor text-sm text-textcolor shadow-lg"
        style="max-height: min(40vh, 15.125rem);"
        onpointerdown={keepFocus}
        onmousedown={keepFocus}
    >
        <ul id={listId} role="listbox" aria-label={language.slashSuggestLabel}>
            {#each shown.items as item, at (item.key)}
                {@const description = item.descKey ? language[item.descKey] : item.desc}
                {@const reason = item.reason ? language[item.reason] : null}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <li
                    id={optionId(at)}
                    role="option"
                    aria-selected={at === active}
                    data-part="chat-slash-option"
                    class="flex min-h-11 cursor-pointer flex-col justify-center px-2 py-1 hover:bg-selected {at === active ? 'bg-selected' : ''} {item.reason ? 'opacity-60' : ''}"
                    onclick={() => accept(at)}
                >
                    <span data-part="chat-slash-name" class="truncate font-bold">{item.label}</span>
                    {#if typeof description === 'string'}
                        <span data-part="chat-slash-desc" class="truncate text-xs text-textcolor2">{description}</span>
                    {/if}
                    {#if typeof reason === 'string'}
                        <span data-part="chat-slash-reason" class="truncate text-xs text-textcolor2">{reason}</span>
                    {/if}
                </li>
            {/each}
        </ul>
        <div data-part="chat-slash-count" aria-live="polite" class="sr-only">{language.slashSuggestCount(shown.items.length)}</div>
    </div>
{/if}
