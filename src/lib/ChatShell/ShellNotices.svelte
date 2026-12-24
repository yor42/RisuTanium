<script lang="ts">
    import { DBState, selIdState } from '../../ts/stores.svelte'
    import { isComposerBusyIn } from '../../ts/process/composerActions.svelte'
    import { aiLawApplies } from '../../ts/globalApi.svelte'
    import { coldStorageHeader, preLoadChat, retryLegacyColdChatLoad } from '../../ts/process/coldstorage.svelte'
    import { coldChatNoticeText, legacyRetryStateFor, legacyRetryView, matchColdStorageLoadErrorKey, type LegacyRetryState } from '../../ts/process/coldstorageData'
    import { getPageStorageMode } from '../../ts/storage/pageStorageMode'
    import { language } from '../../lang'
    import CreatorQuote from '../ChatScreens/CreatorQuote.svelte'
    import CompassIcon from '@lucide/svelte/icons/compass'
    import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
    import { isOnboardingPending, onboardingChatReady } from '../../ts/onboarding'
    import { openOnboardingModal } from '../../ts/onboardingModal.svelte'

    let character = $derived(DBState.db.characters[selIdState.selId])
    let chat = $derived(character?.chats?.[character.chatPage])
    let first = $derived(chat?.message?.[0])
    let errorKey = $derived(matchColdStorageLoadErrorKey(first?.data))
    let retryState: Record<string, LegacyRetryState> = $state({})
    let stateKey = $derived(`${character?.chaId ?? ''}::${errorKey ?? ''}`)
    // Only work in the shown chat holds the retry; a reply written elsewhere does not.
    let shownBusy = $derived(character?.chaId && chat?.id ? isComposerBusyIn({ chaId: character.chaId, chatId: chat.id }) : false)

    // The banner needs the chat's real variables, so it waits until the chat is no longer a cold-storage pointer.
    let showBanner = $derived(isOnboardingPending(character, chat) && onboardingChatReady(chat))
    function openOnboarding(): void {
        if (character?.type !== 'character' || !chat || !onboardingChatReady(chat)) return
        openOnboardingModal(character.chaId, chat)
    }

    async function retry(): Promise<void> {
        if (!character || !errorKey) return
        const key = stateKey
        retryState[key] = 'pending'
        try {
            const result = await retryLegacyColdChatLoad(selIdState.selId, character.chatPage)
            const state = legacyRetryStateFor(result)
            if (state) retryState[key] = state
            else delete retryState[key]
        } catch (error) {
            console.error('Cold storage retry failed:', error)
            retryState[key] = 'retryFailed'
        }
    }
</script>

{#if first?.data?.startsWith(coldStorageHeader) && character}
    {#await preLoadChat(selIdState.selId, character.chatPage)}
        <p data-part="chat-cold-loading" role="status">{language.loadingChatData}</p>
    {:then result}
        {@const notice = coldChatNoticeText(result, first?.data?.slice(coldStorageHeader.length) ?? '')}
        {#if notice !== null}<p data-part="chat-cold-notice" role="status">{notice}</p>{/if}
    {/await}
{:else}
    {#if showBanner}
        <button type="button" data-part="chat-onboarding-banner" onclick={openOnboarding}>
            <CompassIcon aria-hidden="true" />
            <span data-part="chat-onboarding-banner-text"><strong>{language.charOnboardingAvailable}</strong><span>{language.charOnboardingAvailableDesc}</span></span>
            <ChevronRightIcon aria-hidden="true" />
        </button>
    {/if}
    {#if errorKey}
        {@const view = legacyRetryView(retryState[stateKey], getPageStorageMode().kind === 'store2')}
        <div data-part="chat-legacy-cold-notice" role="status">
            <p>{view.text}</p>
            {#if view.detail !== null}<p>{view.detail}</p>{/if}
            {#if view.showRetry}<button disabled={retryState[stateKey] === 'pending' || shownBusy} onclick={() => void retry()}>{language.errors.coldStorageLegacyChatRetryButton}</button>{/if}
        </div>
    {/if}
    {#if chat?.message?.length === 0 && aiLawApplies()}
        <p data-part="chat-ai-law-notice" role="status">{language.aiGenerationWarning}</p>
    {/if}
    {#if character && chat?.message?.length === 0 && character.type !== 'group' && !character.removedQuotes && character.creatorNotes?.length >= 2}
        <CreatorQuote quote={character.creatorNotes} onRemove={() => { character.removedQuotes = true; DBState.db.characters[selIdState.selId] = character }} />
    {/if}
{/if}

<style>
    [data-part="chat-cold-loading"], [data-part="chat-cold-notice"], [data-part="chat-legacy-cold-notice"], [data-part="chat-ai-law-notice"] { margin: var(--space-12) auto; padding: var(--space-7) var(--space-12); max-width: var(--sheet-width-wide); text-align: center; color: var(--nexus-text-secondary); }
    [data-part="chat-legacy-cold-notice"] button { min-height: var(--size-touch); color: var(--nexus-text); }
    [data-part="chat-onboarding-banner"] { display: flex; align-items: center; gap: var(--space-10); width: calc(100% - var(--space-12) * 2); max-width: var(--sheet-width-wide); min-height: var(--size-touch); margin: var(--space-7) auto; padding: var(--space-7) var(--space-10); text-align: start; color: var(--nexus-text); background: var(--nexus-surface-raised); border: 1px solid var(--nexus-edge); border-radius: var(--radius-5); }
    [data-part="chat-onboarding-banner"] :global(svg) { flex: none; color: var(--nexus-text-secondary); }
    [data-part="chat-onboarding-banner-text"] { display: flex; flex-direction: column; flex: 1; min-width: 0; }
    [data-part="chat-onboarding-banner-text"] span { font-size: var(--font-size-sm); color: var(--nexus-text-secondary); }
    [data-part="chat-onboarding-banner"]:focus-visible { outline: var(--focus-ring-w) solid var(--nexus-ring); outline-offset: var(--focus-ring-offset); }
    @media (hover: hover) { [data-part="chat-onboarding-banner"]:hover { border-color: var(--nexus-edge-strong); } }
</style>
