<script lang="ts">
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import type { IrisCardRead } from 'src/ts/iris/irisCardLive'
    import { TRASH_PURGE_AGE_MS } from 'src/ts/storage/trashPurge'

    type LifecycleRead = Extract<IrisCardRead, { kind: 'live-delete' | 'live-create' }>

    interface Props {
        read: LifecycleRead
        /** Whether this card's Apply is in flight. */
        busy: boolean
        /** Whether any card's Apply is in flight. */
        applyingAny: boolean
        /** Whether a run of this conversation is in flight; Apply waits for it. */
        running: boolean
        onapply: () => void
        ondiscard: () => void
    }
    const trashDays = Math.round(TRASH_PURGE_AGE_MS / 86_400_000)
    let { read, busy, applyingAny, running, onapply, ondiscard }: Props = $props()
</script>

<div
    class="flex w-full max-w-full flex-col gap-2 rounded-xl border border-darkborderc bg-darkbg p-3 text-sm text-textcolor"
    data-part="utility-iris-card-lifecycle"
>
    {#if read.kind === 'live-delete'}
        <div class="font-semibold break-words">{fillLang(language.iris.hybridCardDeleteTitle, { name: read.facts.name })}</div>
        <div class="text-xs text-textcolor2">{fillLang(language.iris.hybridCardDeleteCounts, { chats: read.facts.chats, assets: read.facts.assets })}</div>
        <div class="text-xs text-textcolor2">{fillLang(language.iris.hybridCardDeleteRestore, { days: trashDays })}</div>
    {:else}
        <div class="font-semibold break-words">{fillLang(language.iris.hybridCardCreateTitle, { name: read.fields.name })}</div>
        {#if read.fields.desc !== ''}
            <div class="max-w-full whitespace-pre-wrap break-words text-sm text-textcolor2">{read.fields.desc}</div>
        {/if}
        {#if read.fields.firstMessage !== ''}
            <div class="max-w-full whitespace-pre-wrap break-words rounded-e-md border-s-4 border-borderc bg-bgcolor px-2 py-1 text-sm text-textcolor">{read.fields.firstMessage}</div>
        {/if}
        {#if read.fields.lore.length > 0}
            <div class="text-xs text-textcolor2">{fillLang(language.iris.hybridPartsLore, { count: read.fields.lore.length })}</div>
        {/if}
    {/if}
    <div class="flex flex-wrap items-center gap-2">
        <button
            class="risu-focus-ring min-h-11 rounded-lg border border-borderc bg-selected px-4 text-sm font-medium risu-on-selected disabled:opacity-40"
            data-part="utility-iris-card-apply"
            disabled={running || applyingAny || busy}
            onclick={onapply}
        >{language.iris.proposalApply}</button>
        <button
            class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
            data-part="utility-iris-card-discard"
            disabled={running || busy}
            onclick={ondiscard}
        >{language.iris.proposalDiscard}</button>
    </div>
</div>
