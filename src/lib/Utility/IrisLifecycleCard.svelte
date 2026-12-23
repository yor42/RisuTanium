<script lang="ts">
    import Trash2Icon from '@lucide/svelte/icons/trash-2'
    import UserPlusIcon from '@lucide/svelte/icons/user-plus'
    import { language } from 'src/lang'
    import { fillLang } from 'src/lang/fill'
    import type { IrisCardRead } from 'src/ts/iris/irisCardLive'
    import { IRIS_CARD_COLLAPSE_OVER } from 'src/ts/iris/irisCardClip'
    import { isGeneratingIn } from 'src/ts/process/chatOrigin'
    import { escapeForApproval } from 'src/ts/process/mcp/risuaccess/writeApproval'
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

    const uid = $props.id()
    const titleId = `${uid}-title`
    const restoreId = `${uid}-restore`
    const descId = `${uid}-desc`
    const greetingId = `${uid}-greeting`
    const writingId = `${uid}-writing`

    // Reactive through the reply registrations: the line follows a reply starting or ending without a remount. Apply stays enabled,
    // since moving the character to the trash stops the reply.
    const writing = $derived(read.kind === 'live-delete' && read.item.target.k === 'character' && isGeneratingIn({ chaId: read.item.target.id }))

    let descOpen = $state(false)
    let greetingOpen = $state(false)

    // Names and proposed text are model text: escaped like the other cards, then shown as plain text only.
    const shown = (value: string, singleLine: boolean): string => escapeForApproval(value, { singleLine })
    const cut = (text: string, open: boolean): string => (text.length > IRIS_CARD_COLLAPSE_OVER && !open ? `${text.slice(0, IRIS_CARD_COLLAPSE_OVER)}…` : text)
</script>

<div
    class="flex w-full max-w-full flex-col gap-2 rounded-xl border bg-darkbg p-3 text-sm text-textcolor {read.kind === 'live-delete' ? 'border-draculared/60' : 'border-borderc'}"
    role="group"
    aria-labelledby={titleId}
    data-part="utility-iris-card-lifecycle"
>
    {#if read.kind === 'live-delete'}
        <div class="flex items-start gap-2">
            <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-draculared/15 text-draculared" aria-hidden="true"><Trash2Icon size={18} /></span>
            <div class="min-w-0 pt-1 font-semibold break-words" id={titleId}>{fillLang(language.iris.hybridCardDeleteTitle, { name: shown(read.facts.name, true) })}</div>
        </div>
        <div class="flex flex-col gap-0.5 rounded-md bg-bgcolor px-2 py-1.5">
            <div class="text-xs text-textcolor2">{fillLang(language.iris.hybridCardDeleteCounts, { chats: read.facts.chats, assets: read.facts.assets })}</div>
            <div class="text-xs text-textcolor2" id={restoreId}>{fillLang(language.iris.hybridCardDeleteRestore, { days: trashDays })}</div>
            {#if writing}
                <div class="text-xs text-textcolor2" id={writingId} data-testid="iris-card-delete-writing">{language.iris.hybridCardDeleteWriting}</div>
            {/if}
        </div>
    {:else}
        <div class="flex items-start gap-2">
            <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-selected/20 text-textcolor" aria-hidden="true"><UserPlusIcon size={18} /></span>
            <div class="min-w-0 pt-1 font-semibold break-words" id={titleId}>{fillLang(language.iris.hybridCardCreateTitle, { name: shown(read.fields.name, true) })}</div>
        </div>
        {#if read.fields.desc !== ''}
            {@const text = shown(read.fields.desc, false)}
            <div class="flex flex-col gap-1">
                <div class="text-xs font-semibold text-textcolor2">{language.description}</div>
                <div class="max-w-full whitespace-pre-wrap break-words text-sm text-textcolor2" id={descId}>{cut(text, descOpen)}</div>
                {#if text.length > IRIS_CARD_COLLAPSE_OVER}
                    <button
                        class="risu-focus-ring min-h-11 self-start rounded-lg px-2 text-xs text-textcolor2 underline"
                        aria-expanded={descOpen}
                        aria-controls={descId}
                        onclick={() => { descOpen = !descOpen }}
                    >{descOpen ? language.othersUi.showLess : language.othersUi.showMore}</button>
                {/if}
            </div>
        {/if}
        {#if read.fields.firstMessage !== ''}
            {@const text = shown(read.fields.firstMessage, false)}
            <div class="flex flex-col gap-1">
                <div class="text-xs font-semibold text-textcolor2">{language.firstMessage}</div>
                <div class="max-w-full whitespace-pre-wrap break-words rounded-e-md border-s-4 border-borderc bg-bgcolor px-2 py-1 text-sm text-textcolor" id={greetingId}>{cut(text, greetingOpen)}</div>
                {#if text.length > IRIS_CARD_COLLAPSE_OVER}
                    <button
                        class="risu-focus-ring min-h-11 self-start rounded-lg px-2 text-xs text-textcolor2 underline"
                        aria-expanded={greetingOpen}
                        aria-controls={greetingId}
                        onclick={() => { greetingOpen = !greetingOpen }}
                    >{greetingOpen ? language.othersUi.showLess : language.othersUi.showMore}</button>
                {/if}
            </div>
        {/if}
        {#if read.fields.lore.length > 0}
            <div class="text-xs text-textcolor2">{fillLang(language.iris.hybridPartsLore, { count: read.fields.lore.length })}</div>
        {/if}
    {/if}
    <div class="flex flex-wrap items-center gap-2">
        {#if read.kind === 'live-delete'}
            <button
                class="risu-focus-ring min-h-11 rounded-lg border border-draculared bg-draculared/15 px-4 text-sm font-medium text-draculared hover:bg-draculared/25 disabled:opacity-40"
                data-part="utility-iris-card-apply"
                aria-describedby={writing ? `${restoreId} ${writingId}` : restoreId}
                aria-busy={busy}
                disabled={running || applyingAny || busy}
                onclick={onapply}
            >{language.iris.hybridCardDeleteApply}</button>
        {:else}
            <button
                class="risu-focus-ring min-h-11 rounded-lg border border-borderc bg-selected px-4 text-sm font-medium risu-on-selected disabled:opacity-40"
                data-part="utility-iris-card-apply"
                aria-busy={busy}
                disabled={running || applyingAny || busy}
                onclick={onapply}
            >{language.iris.hybridCardCreateApply}</button>
        {/if}
        <button
            class="risu-focus-ring min-h-11 rounded-lg border border-darkborderc px-4 text-sm text-textcolor hover:bg-darkbutton disabled:opacity-40"
            data-part="utility-iris-card-discard"
            disabled={running || busy}
            onclick={ondiscard}
        >{language.iris.proposalDiscard}</button>
    </div>
</div>
