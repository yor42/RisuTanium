<script lang="ts" module>
    import { formatWhen as formatWhenOf } from './formatWhen'

    /** The time a conversation was last updated, in the reader's own format. */
    export function formatWhen(at: number): string {
        return formatWhenOf(at)
    }

    /** Rows drawn at first and added by each Show more: a long list costs one page of rows to open, not one row per saved conversation. */
    export const HISTORY_PAGE = 50
</script>

<script lang="ts">
    import { language } from 'src/lang'
    import { alertConfirm } from 'src/ts/alert'
    import { isSideChatRecord, readAssistantBinding, readOnlyReason, readSideChatKey, type Conversation, type Placeholder } from 'src/ts/process/utility/conversations/conversationModel'
    import { placeholderConversations, readableConversations } from 'src/ts/process/utility/conversations/conversationStore'
    import { conversationTitle } from 'src/ts/process/utility/conversations/conversationTitle'
    import { findSideChatIn, sideChatSubjectOf } from 'src/ts/process/utility/conversations/sideChat'
    import { deleteAllSavedConversations, deleteSavedConversation, openUtilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { listWorkspaces } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
    import Button from '../UI/GUI/Button.svelte'
    import SelectInput from '../UI/GUI/SelectInput.svelte'

    interface Props {
        /** Called after a conversation was resumed, so the screen can close this panel. */
        onopen?: () => void
    }

    let { onopen }: Props = $props()

    const text = $derived(language.utility.history)
    const ALL = 'all'
    const NONE = 'none'
    let filter = $state(ALL)
    let drawn = $state(HISTORY_PAGE)

    const saved = $derived(readableConversations())
    const unreadable = $derived(placeholderConversations())
    const workspaces = $derived(listWorkspaces())
    const matching = $derived(
        saved
            .filter((conversation) => matches(conversation, filter))
            .sort((a, b) => b.record.updatedAt - a.record.updatedAt),
    )
    const rows = $derived(matching.slice(0, drawn))
    const hidden = $derived(matching.length - rows.length)

    $effect.pre(() => {
        void filter
        drawn = HISTORY_PAGE
    })

    function workspaceOf(conversation: Conversation): string | null {
        return typeof conversation.record.workspaceId === 'string' ? conversation.record.workspaceId : null
    }

    function matches(conversation: Conversation, selected: string): boolean {
        if (selected === ALL) {
            return true
        }
        const id = workspaceOf(conversation)
        return selected === NONE ? id === null : id === selected.slice(3)
    }

    function workspaceName(id: string): string {
        return workspaces.find((workspace) => workspace.id === id)?.name ?? language.utility.workspaces.pickerGone
    }

    function titleOf(conversation: Conversation): string {
        return conversationTitle(conversation) || text.untitled
    }

    function placeholderTitle(item: Placeholder): string {
        return typeof item.title === 'string' && item.title !== '' ? item.title : text.untitled
    }

    /** What a side chat row says it is about; '' for a record that is not a side chat or whose key this build cannot read. */
    function subjectText(conversation: Conversation): string {
        const subject = sideChatSubjectOf(conversation, DBState.db.characters ?? [])
        if (subject === null || subject.kind === 'unreadable') {
            return ''
        }
        if (subject.kind === 'general') {
            return language.utility.sideChatGeneralTitle
        }
        const id = subject.kind === 'character' ? subject.chaId : subject.id
        if (subject.removed) {
            return subject.kind === 'character' ? language.utility.sideChatRemovedCharacter : language.utility.sideChatRemovedGroup
        }
        const name = DBState.db.characters?.find((slot) => slot?.chaId === id)?.name
        return typeof name === 'string' && name.trim() !== '' ? name : language.utility.sideChatUnnamed
    }

    /** A side chat that is not the one its (key, assistant) pair opens; a record whose key or assistant cannot be read is never earlier. */
    function earlierSideChat(conversation: Conversation): boolean {
        const read = readSideChatKey(conversation.record)
        const binding = readAssistantBinding(conversation.record)
        return read.kind === 'key' && binding.kind === 'bound' && findSideChatIn(saved, read.key, binding.id)?.id !== conversation.id
    }

    function badge(conversation: Conversation): string {
        if (isSideChatRecord(conversation.record)) {
            return language.utility.sideChatMarker
        }
        return conversation.record.mode === 'utility' ? text.modeUtility : conversation.record.mode === 'hybrid' ? text.modeHybrid : text.modeOther
    }

    function resumable(conversation: Conversation): boolean {
        return readOnlyReason(conversation) === null
    }

    /** The conversation names a workspace that no longer exists: it opens read-only but cannot be resumed (MC-3374). */
    function workspaceGone(conversation: Conversation): boolean {
        const id = workspaceOf(conversation)
        return id !== null && !workspaces.some((workspace) => workspace.id === id)
    }

    async function resume(conversation: Conversation) {
        // A side chat opens in the layer over the open screen; the entry loads on the tap, as the layer does.
        const result = isSideChatRecord(conversation.record)
            ? await (await import('../SideChat/sideChatEntry')).openSideChatRecord(conversation.id)
            : await openUtilityConversation(conversation.id, () => alertConfirm(text.leaveConfirm))
        if (result === 'opened') {
            onopen?.()
        }
    }

    async function remove(conversation: Conversation) {
        await deleteSavedConversation(conversation.id, ({ title, running }) =>
            alertConfirm(text.deleteConfirm(title === '' ? text.untitled : title) + (running ? text.stopsReply : '')))
    }

    async function removeAll() {
        await deleteAllSavedConversations(({ count, running }) =>
            alertConfirm(text.deleteAllConfirm(count) + (unreadable.length > 0 ? text.deleteAllLeavesUnreadable : '') + (running ? text.stopsReply : '')))
    }
</script>

<section class="flex flex-col gap-2 rounded-md border border-darkborderc p-3" data-testid="conversation-history">
    <h2 class="text-lg font-bold">{text.heading}</h2>
    <div class="flex flex-wrap items-center gap-2">
        <span id="utility-history-filter-label" class="text-textcolor2">{text.filterLabel}</span>
        <SelectInput labelId="utility-history-filter-label" bind:value={filter} className="min-h-11 min-w-48">
            <option value={ALL}>{text.filterAll}</option>
            <option value={NONE}>{text.filterNone}</option>
            {#each workspaces as workspace (workspace.id)}
                <option value={`ws:${workspace.id}`}>{workspace.name}</option>
            {/each}
        </SelectInput>
        <span class="text-sm text-textcolor2" data-testid="history-total">{text.total(saved.length)}</span>
        <Button className="min-h-11" styled="danger" disabled={saved.length === 0} onclick={removeAll}>{text.deleteAll}</Button>
    </div>

    {#if saved.length === 0}
        <p class="text-textcolor2" data-testid="history-none">{text.none}</p>
    {/if}

    <ul class="flex flex-col gap-2" data-testid="history-list">
        {#each rows as conversation (conversation.id)}
            <li class="flex flex-wrap items-center gap-2 rounded-md border border-darkborderc bg-darkbg p-2" data-testid="history-row">
                <div class="flex min-w-0 grow flex-col">
                    <span class="break-words" data-testid="history-title">{titleOf(conversation)}</span>
                    <span class="text-sm text-textcolor2">
                        <span class="rounded-md border border-darkborderc px-1" data-testid="history-badge">{badge(conversation)}</span>
                        {#if subjectText(conversation) !== ''}
                            <span data-testid="history-side-chat-subject">{subjectText(conversation)}</span>
                        {/if}
                        {#if earlierSideChat(conversation)}
                            <span data-testid="history-side-chat-earlier">{language.utility.sideChatEarlier}</span>
                        {/if}
                        {text.updated(formatWhen(conversation.record.updatedAt))}
                        {#if workspaceOf(conversation) !== null}
                            · <span data-testid="history-workspace">{workspaceName(workspaceOf(conversation) as string)}</span>
                        {/if}
                    </span>
                    {#if !resumable(conversation)}
                        <span class="text-sm text-draculared" data-testid="history-needs-newer">{text.needsNewer}</span>
                    {:else if workspaceGone(conversation)}
                        <span class="text-sm text-draculared" data-testid="history-workspace-gone">{text.workspaceGone}</span>
                    {/if}
                </div>
                {#if resumable(conversation) && workspaceGone(conversation)}
                    <button
                        class="min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs risu-focus-ring disabled:cursor-not-allowed disabled:opacity-50"
                        data-testid="history-resume"
                        disabled
                    >{text.resume}</button>
                    <button
                        class="min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs transition-colors duration-200 hover:bg-darkbg risu-focus-ring"
                        data-testid="history-open-readonly"
                        onclick={() => resume(conversation)}
                    >{text.openReadOnly}</button>
                {:else}
                    <button
                        class="min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs transition-colors duration-200 hover:bg-darkbg risu-focus-ring"
                        data-testid="history-resume"
                        onclick={() => resume(conversation)}
                    >{resumable(conversation) ? text.resume : text.openReadOnly}</button>
                {/if}
                <button
                    class="min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs transition-colors duration-200 hover:bg-darkbg risu-focus-ring"
                    data-testid="history-delete"
                    onclick={() => remove(conversation)}
                >{text.delete}</button>
            </li>
        {/each}
    </ul>

    {#if hidden > 0}
        <button
            class="min-h-11 rounded-md border border-darkborderc bg-transparent px-4 py-2 text-md text-textcolor2 shadow-xs transition-colors duration-200 hover:bg-darkbg risu-focus-ring"
            data-testid="history-show-more"
            onclick={() => (drawn += HISTORY_PAGE)}
        >{text.showMore(hidden)}</button>
    {/if}

    {#if unreadable.length > 0}
        <div class="text-sm text-textcolor2" data-testid="history-unreadable">
            <p>{text.unreadableFooter(unreadable.length)}</p>
            <ul class="list-disc pl-6">
                {#each unreadable as item}
                    <li>{placeholderTitle(item)}</li>
                {/each}
            </ul>
        </div>
    {/if}
</section>
