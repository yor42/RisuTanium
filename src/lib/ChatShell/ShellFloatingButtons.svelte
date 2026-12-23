<script lang="ts">
    import ArrowDownIcon from '@lucide/svelte/icons/arrow-down'
    import SparklesIcon from '@lucide/svelte/icons/sparkles'
    import { additionalFloatingActionButtons, chatPanelStore } from '../../ts/stores.svelte'
    import { language } from '../../lang'
    import { badgeText } from '../../ts/chatShell/jumpTarget'
    import PluginDefinedIcon from '../Others/PluginDefinedIcon.svelte'
    import type { IrisPersona } from '../../ts/iris/irisPersona'

    interface Props { visible: boolean; count: number; onclick: () => void; iris?: (() => void) | null; sideChat?: boolean; irisPersona?: IrisPersona; onheight?: (px: number) => void }
    let { visible, count, onclick, iris = null, sideChat = false, irisPersona = 'iris', onheight }: Props = $props()
    // The column sits inside an {#if}, so its element is state: the effect below attaches when the column appears later and detaches when it goes.
    let column = $state<HTMLDivElement | null>(null)
    $effect(() => {
        const el = column
        if (!el) return
        const publish = () => onheight?.(el.offsetHeight)
        publish()
        let observer: ResizeObserver | null = null
        if (typeof ResizeObserver !== 'undefined') {
            observer = new ResizeObserver(publish)
            observer.observe(el)
        }
        return () => {
            observer?.disconnect()
            onheight?.(0)
        }
    })
    let irisLabel = $derived(sideChat ? language.utility.sideChatOpen : irisPersona === 'plain' ? language.iris.assistantOpen : language.iris.open)
    // The count is part of the accessible name: a new reply is never announced while the reader is scrolled back.
    let label = $derived(count > 0 ? language.chatShellJumpLatestWithNew(language.chatShellJumpLatest, language.chatShellNewCount(count)) : language.chatShellJumpLatest)
</script>

{#if chatPanelStore.length > 0}
    <div data-part="chat-plugin-panels">
        {#each chatPanelStore as panel (panel.id)}
            <section data-part="chat-plugin-panel" data-plugin-chat-panel={panel.id} style="contain: paint; isolation: isolate;">
                <div class={panel.className ?? ''} data-plugin-chat-panel-body>{@html panel.html}</div>
            </section>
        {/each}
    </div>
{/if}
{#if visible}
    <button data-part="chat-new-message" aria-label={label} {onclick}><ArrowDownIcon aria-hidden="true" />{#if count > 0}<span class="badge">{badgeText(count)}</span>{/if}</button>
{/if}
{#if iris || additionalFloatingActionButtons.length > 0}
    <div bind:this={column} data-part="chat-floating-actions">
        {#if iris}
            <button data-part="chat-iris-handle" aria-label={irisLabel} title={irisLabel} onclick={() => iris()}><SparklesIcon aria-hidden="true" size={20} /></button>
        {/if}
        {#each additionalFloatingActionButtons as button (button.id)}
            <button aria-label={button.name} onclick={() => button.callback()}><PluginDefinedIcon ico={button} />{button.name}</button>
        {/each}
    </div>
{/if}

<style>
    [data-part="chat-plugin-panels"] { display: flex; flex-direction: column; gap: var(--space-7); padding: var(--space-7) var(--space-12); }
    [data-part="chat-plugin-panel"] { border: 1px solid var(--nexus-edge); background: var(--nexus-surface-flat); color: var(--nexus-text); padding: var(--space-10); border-radius: var(--radius-5); }
    [data-part="chat-floating-actions"] { position: absolute; top: calc(var(--header-height) + var(--space-7)); right: calc(var(--space-12) + env(safe-area-inset-right)); display: flex; flex-direction: column; gap: var(--space-7); z-index: calc(var(--pattern-z-layer) - 1); }
    :global([data-part="chat-shell"][data-find-open]) [data-part="chat-floating-actions"] { top: calc(var(--header-height) + var(--size-17) + var(--space-7)); }
    [data-part="chat-floating-actions"] button, [data-part="chat-new-message"] { background: var(--nexus-surface-raised); color: var(--nexus-text); min-height: var(--size-touch); border-radius: var(--radius-pill); padding: var(--space-7) var(--space-10); }
    [data-part="chat-floating-actions"] [data-part="chat-iris-handle"] { width: var(--size-touch); height: var(--size-touch); padding: 0; display: flex; align-items: center; justify-content: center; border-radius: var(--radius-circle); border: 1px solid var(--nexus-edge-strong); box-shadow: var(--shadow-float); }
    @media (hover: hover) { [data-part="chat-floating-actions"] [data-part="chat-iris-handle"]:hover { border-color: var(--nexus-text); } }
    [data-part="chat-floating-actions"] [data-part="chat-iris-handle"]:focus-visible { outline: var(--focus-ring-w) solid var(--nexus-ring); outline-offset: var(--focus-ring-offset); }
    @media (forced-colors: active) {
        [data-part="chat-floating-actions"] [data-part="chat-iris-handle"] { border-color: ButtonText; box-shadow: none; }
        [data-part="chat-floating-actions"] [data-part="chat-iris-handle"]:focus-visible { outline: var(--focus-ring-w-forced) solid Highlight; }
    }
    [data-part="chat-new-message"] { position: absolute; z-index: calc(var(--pattern-z-layer) - 1); bottom: var(--chat-jump-bottom); inset-inline-end: var(--space-12); width: var(--size-touch-lg); height: var(--size-touch-lg); min-height: 0; padding: 0; border-radius: var(--radius-circle); display: flex; align-items: center; justify-content: center; animation: jump-latest-in var(--chat-dur-fast) var(--chat-ease-out) both; }
    [data-part="chat-new-message"] .badge { position: absolute; top: calc(var(--space-4) * -1); right: calc(var(--space-4) * -1); min-width: var(--space-16); padding: 0 var(--space-4); border-radius: var(--radius-pill); background: var(--nexus-accent); color: var(--color-on-accent); font-size: var(--font-size-xs); line-height: var(--space-16); text-align: center; }
    @keyframes jump-latest-in { from { opacity: 0; transform: translateY(var(--space-8)); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { :global(html:not(.rm-off)) [data-part="chat-new-message"] { animation: none; } }
    :global(html.rm) [data-part="chat-new-message"], :global(html[data-low-power]) [data-part="chat-new-message"], :global(html.nexus-low-power) [data-part="chat-new-message"] { animation: none; }
</style>
