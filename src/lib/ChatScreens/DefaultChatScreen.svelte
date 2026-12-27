<script lang="ts">
  import { warnOnReject } from "src/ts/warnOnReject";
    import { isImeComposing } from "src/ts/ime/compositionGuard";

    import Suggestion from './Suggestion.svelte';
    import SlashSuggest from './SlashSuggest.svelte';
    import NotificationsOffNotice from './NotificationsOffNotice.svelte';
    import ReplyRunningNotice from './ReplyRunningNotice.svelte';
    import ChatAutoApproveNotice from './ChatAutoApproveNotice.svelte';
    import { CameraIcon, DatabaseIcon, DicesIcon, GlobeIcon, ImagePlusIcon, LanguagesIcon, Laugh, MenuIcon, MicOffIcon, PackageIcon, CompassIcon, ChevronRightIcon, Plus, RefreshCcwIcon, ReplyIcon, Send, StepForwardIcon, XIcon, BrainIcon, ArrowDown, SparkleIcon } from "@lucide/svelte";
    import { selectedCharID, PlaygroundStore, createSimpleCharacter, hypaV3ModalOpen, ScrollToMessageStore, additionalChatMenu, additionalFloatingActionButtons, easyPanelStore, chatPanelStore } from "../../ts/stores.svelte";
    import { onDestroy, untrack, type Snippet } from 'svelte';
    import { afterFlush } from '../../ts/afterFlush';
    import { fitHeight, sizedState, type SizedState } from "../../ts/composerAutosize";
    import Chat from "./Chat.svelte";
    import { DBState } from 'src/ts/stores.svelte';
    import { useCharImageLookups } from "../../ts/media/charImageLookups";
    import { nativeReplyRunsIn } from "../../ts/nativeReply/runningReplies.svelte";
    import { relistWhileNativeBlocked } from "../../ts/nativeReply/runningRelist.svelte";
    import { processStageIn } from "../../ts/process/generationOwnership.svelte";
    import { firstMessageIndexOf, firstMessageOf, nextFirstMessageIndex } from "../../ts/process/firstMessage";
    import { findCharacterbyId, livePersona, sleep } from "../../ts/util";
    import { language } from "../../lang";
    import { chroMemoryModeOf, chroMemoryOn, legacyEngineFields } from "../../ts/process/memory/memoryEngine";
    import { effectiveMemory } from "../../ts/parser/chatToggleScope";
    import { chroMemoryEmbedder } from "../../ts/process/memory/chroMemory/denseEmbedder";
    import { prefetchChroMemoryVectors, releaseChroMemoryPrefetch } from "../../ts/process/memory/chroMemory/shadow";
    import { startChatTokenPrewarm } from "../../ts/tokenizerPrewarm";
    import { runChatScreenshot } from "src/ts/chatScreenshot";
    import { alertError, showHypaV2Alert } from "../../ts/alert";
    import CreatorQuote from "./CreatorQuote.svelte";
    import { stopTTS } from "src/ts/process/tts";
    import { canChatSpeak } from "src/ts/process/ttsModes";
    import HomeShell from '../UI/Home/HomeShell.svelte';
    import PlainChatView from './PlainChatView.svelte';
    import { plainChatTarget } from '../../ts/chatOpeningState.svelte';
    import AssetInput from './AssetInput.svelte';
    import { aiLawApplies, chatFoldedState, chatFoldedStateMessageIndex, downloadFile } from 'src/ts/globalApi.svelte';
    import { v4 } from 'uuid';
    import { postChatFile } from 'src/ts/process/files/multisend';
    import { forgetInlayRender, getInlayDraftPreview } from 'src/ts/process/files/inlays';
    import { formatMiB } from 'src/ts/drive/backupUpstreamSizes';
    import { coldStorageHeader, preLoadChat, retryLegacyColdChatLoad } from 'src/ts/process/coldstorage.svelte';
    import { coldChatNoticeText, legacyRetryStateFor, legacyRetryView, matchColdStorageLoadErrorKey, type LegacyRetryState } from 'src/ts/process/coldstorageData';
    import { getPageStorageMode, pageStorageModeStore } from 'src/ts/storage/pageStorageMode';
    import { utilityOpen, utilityScreenMounts } from '../Utility/utilityGate';
    import UtilityWaiting from '../Utility/UtilityWaiting.svelte';
    import { parkedCount } from '../../ts/process/utility/utilityParkedQuestions.svelte';
    import { loadUtilityScreen as loadUtilityScreenOnce } from '../Utility/loadUtilityScreen';
    import Chats from './Chats.svelte';
    import Button from '../UI/GUI/Button.svelte';
    import PluginDefinedIcon from '../Others/PluginDefinedIcon.svelte';
    import OnboardingFloatingButton from '../Others/OnboardingFloatingButton.svelte';
    import { getActiveOnboarding, isOnboardingPending, onboardingChatReady } from 'src/ts/onboarding';
    import { openOnboardingModal } from 'src/ts/onboardingModal.svelte';
    import { getAdditionalChatLoadPages, getInitialChatLoadPages, pagesOnReturn } from 'src/ts/chatLoadPages';
    import { legacyMountCap, legacyTrimPages } from './legacyWindow';
    import { COMPOSER_DRAFT_KIND, hasMessageEditorDrafts, onDraftsChanged, registerDraft, unregisterDraft } from 'src/ts/localDrafts';
    import { chatWindowKey, createChatWindowPolicy, runWithFullWindow } from 'src/ts/chatWindowPolicy';
    import {
        send as composerSend,
        sendContinue as composerSendContinue,
        reroll as composerReroll,
        unReroll as composerUnReroll,
        stepSibling as composerStepSibling,
        branchAt as composerBranchAt,
        runAutoMode as composerRunAutoMode,
        abortChat as composerAbortChat,
        updateInputTransateMessage as composerUpdateInputTransateMessage,
        isComposerBusyIn,
        stopComposerWorkIn,
        isComposerLockedIn,
        isAutoModeActive,
        type ComposerActionsSource
    } from 'src/ts/process/composerActions.svelte';
    import type { OriginHint } from 'src/ts/process/chatOrigin';
    import * as composerDrafts from 'src/ts/process/composerDrafts.svelte';
    import { attachmentsForDraft, createComposerSurface, trackChatFileAttachment, trackChatFileUpload } from 'src/ts/process/composerSurface.svelte';
    import { attachComposerBatch, fileDragOver, fileDrop } from 'src/ts/process/files/composerDrop';
    import { filesOfClipboard, planFiles } from 'src/ts/process/files/attachFiles';
    import { chatSurface } from './chatSurface.svelte';
    import { streamTextHold } from 'src/ts/chatShell/streamTextHold';
    import { holdRowLayout, releaseRowHoldAfterFrames } from 'src/ts/gui/legacyRowVisibility';
    import { touchInput } from 'src/ts/gui/classicChatLayout';
    import { backCloseHandler, registerBackHandler } from 'src/ts/backHandlers';
    import { sidebarCoversChat } from 'src/ts/sidebarCover';

    const loadPlaygroundMenu = () => import('../Playground/PlaygroundMenu.svelte').then(m => m.default);

    const loadUtilityScreen = () => loadUtilityScreenOnce(() => import('../Utility/UtilityScreen.svelte'))
    
    interface Props {
        openModuleList?: boolean;
        openChatList?: boolean;
        customStyle?: string;
        // The sidebar toggle the phone header carries, passed by the screen that owns the sidebar arrow.
        phoneHeaderToggle?: Snippet;
    }

    // The first-message icon is read through a hold that lasts as long as this screen.
    const lookups = useCharImageLookups()
    let openMenu = $state(false)
    // The composer row's measured height, which positions the touch side menu above it; 0 until measured.
    let composerHeight = $state(0)
    let composerRow = $state<HTMLElement>()
    let rootEle = $state<HTMLElement>()
    $effect(() => {
        const row = composerRow
        if(!row){
            return
        }
        const measure = () => { composerHeight = row.offsetHeight }
        measure()
        if(typeof ResizeObserver === 'undefined'){
            return
        }
        const observer = new ResizeObserver(measure)
        observer.observe(row)
        return () => observer.disconnect()
    })
    let loadPages = $state(getInitialChatLoadPages(DBState.db))
    // Stage A (A-lite) of the chat-list-window plan: bounds loadPages back to
    // its initial value on a chat-identity change, but only when no message
    // editor is open. The window-reset token below signals Chats to scroll to
    // the bottom only when a reset actually lowered the window.
    let windowResetToken = $state(0)
    const chatWindowPolicyInstance = createChatWindowPolicy({
        initial: () => getInitialChatLoadPages(DBState.db),
        editorsOpen: hasMessageEditorDrafts,
    })
    let doingChatInputTranslate = false
    let toggleStickers:boolean = $state(false)
    let showNewMessageButton = $state(false)
    let chatsInstance: any = $state()
    let isScrollingToMessage = $state(false)
    let { openModuleList = $bindable(false), openChatList = $bindable(false), customStyle = '', phoneHeaderToggle }: Props = $props();
    // Ids of the composer textareas' naming elements stay unique across mounted screens.
    const composerUid = $props.id()

    // Opening Settings closes the composer menu and the sticker row.
    let seenCloseEpoch = chatSurface.closeEpoch
    $effect(() => {
        const epoch = chatSurface.closeEpoch
        if(epoch === seenCloseEpoch){
            return
        }
        seenCloseEpoch = epoch
        openMenu = false
        toggleStickers = false
    })
    // Registered only while open, so the newest open layer closes first. Each declines while the sidebar covers the chat.
    $effect(() => {
        if(!openMenu){
            return
        }
        return registerBackHandler(backCloseHandler({
            isOpen: () => openMenu && !sidebarCoversChat(),
            snapshot: () => openMenu,
            close: () => { openMenu = false },
        }))
    })
    $effect(() => {
        if(!toggleStickers){
            return
        }
        return registerBackHandler(backCloseHandler({
            isOpen: () => toggleStickers && !sidebarCoversChat(),
            snapshot: () => toggleStickers,
            close: () => { toggleStickers = false },
        }))
    })
    let currentCharacter = $derived(DBState.db.characters[$selectedCharID])
    // Onboarding entries need the chat's real variables, so none shows while the chat is still a cold-storage pointer.
    const onboardingChat = $derived(currentCharacter?.chats?.[currentCharacter.chatPage])
    const activeOnboarding = $derived(getActiveOnboarding(currentCharacter))
    const onboardingEntry = $derived(activeOnboarding && onboardingChatReady(onboardingChat) ? activeOnboarding : null)
    const showOnboardingBanner = $derived(isOnboardingPending(currentCharacter, onboardingChat) && onboardingChatReady(onboardingChat))
    const showOnboardingFloat = $derived(onboardingEntry?.floatingButton === true && currentCharacter?.type === 'character')

    function openOnboarding() {
        if (currentCharacter?.type !== 'character' || !onboardingChat) {
            return
        }
        openOnboardingModal(currentCharacter.chaId, onboardingChat)
        openMenu = false
    }
    let currentChatObj = $derived(currentCharacter?.chats?.[currentCharacter.chatPage])
    let lv = $derived(legacyEngineFields(DBState.db))
    let currentChat = $derived(currentChatObj?.message ?? [])

    // Opening a hybrid chat starts its persisted-vector read, so the first send does not outrun it. Only the chat's
    // identity and the retrieval settings are tracked; leaving the chat frees a read no send used.
    $effect(() => {
        const owner = currentCharacter
        const chat = currentChatObj
        if (!owner || !chat) return
        const ownerId = owner.chaId
        const chatId = chat.id
        const settings = DBState.db.ltmSettings
        if (chroMemoryModeOf(DBState.db, effectiveMemory(owner, chat), settings) !== 'inject') return
        prefetchChroMemoryVectors({ ownerId, chatId, ltmSettings: settings, embedder: chroMemoryEmbedder })
        return () => releaseChroMemoryPrefetch(ownerId, chatId)
    })

    // Opening a chat warms its token counts in idle slices, so the first send after a cold start finds them cached.
    // Only the chat's identity is tracked; leaving the chat or editing it does not restart the run.
    $effect(() => {
        const chat = currentChatObj
        if (!chat) return
        const texts = untrack(() => {
            const out: string[] = []
            const messages = chat.message ?? []
            for (let i = messages.length - 1; i >= 0; i--) out.push(messages[i].data)
            return out
        })
        const run = startChatTokenPrewarm(texts)
        return () => run.cancel()
    })

    const composerSurface = createComposerSurface({ character: () => currentCharacter, chat: () => currentChatObj })
    let shownDraft = $derived(composerSurface.shownDraft)
    let shownAttachments = $derived(attachmentsForDraft(composerSurface.currentDraftKey))
    function attachmentMiB(bytes: number): string {
        return (bytes / (1024 * 1024)).toFixed(1)
    }

    /**
     * The objects the on-screen chat is read through, for a job that goes on
     * writing to that chat after a switch. Read alongside `resolveDraftKeyForWrite`,
     * in the same synchronous stretch.
     */
    function resolveOriginHintForWrite(): OriginHint | null {
        const char = currentCharacter
        const chat = currentChatObj
        return char && chat ? { owner: char, chat } : null
    }

    const resolveDraftKeyForWrite = composerSurface.resolveDraftKeyForWrite
    const writeDraftAt = composerSurface.writeDraftAt
    const writeDraft = composerSurface.writeDraft

    // Reads the same currentCharacter/chatPage expressions as currentChat
    // above, so the key and the messages can never diverge. This effect's
    // reactive dependencies are those underlying values -- currentCharacter,
    // its chats array, chatPage, the chat object, and its .id -- not the key
    // string itself, so the effect can re-run for reasons that leave the key
    // unchanged (e.g. a chat being added to the array). The policy only
    // resets loadPages when the resulting key string actually changes.
    // loadPages and the policy's initial-value read are wrapped in untrack,
    // so they don't add extra dependencies of their own.
    $effect.pre(() => {
        const key = chatWindowKey(currentCharacter?.chaId, currentCharacter?.chats?.[currentCharacter.chatPage])
        untrack(() => {
            const { next, lowered } = chatWindowPolicyInstance.onKey(key, loadPages)
            if(next !== loadPages){
                loadPages = next
            }
            if(lowered){
                windowResetToken += 1
            }
        })
    })

    // Applies a pending screenshot restore (Stage A, A-lite) once every
    // message editor has closed. Only a pending screenshot restore can lower
    // loadPages here -- a draft closing by itself never does, since
    // policy.onDraftsChanged() returns null unless a restore is pending.
    // This never bumps windowResetToken: going from Infinity back to the
    // pre-screenshot value only removes the oldest messages, and the scroll
    // origin is the bottom, so the view stays put; bumping here would jump
    // the user away from a message they just saved. windowResetToken is
    // bumped only by a reset in onKey that lowered the window.
    const unsubscribeDraftsChanged = onDraftsChanged(() => {
        const restored = chatWindowPolicyInstance.onDraftsChanged()
        if(restored !== null){
            loadPages = restored
        }
    })
    onDestroy(unsubscribeDraftsChanged)

    // CHORE-07 stage 7c-2: retry state for a legacy error-text chat (one
    // that hit a failed cold read before stage 7b shipped), keyed by
    // `chaId` + the recovered cold-storage key rather than the optional
    // `chat.id`, so a result never leaks onto another chat. `'pending'`
    // disables the Retry button; the other states hold the last outcome
    // until a fresh retry (or a successful one, which makes the whole notice
    // disappear since message[0] stops matching the error text) replaces it.
    // `legacyRetryStateFor` chooses the state for a result and
    // `legacyRetryView` the notice for a state.
    let coldChatRetryState: Record<string, LegacyRetryState> = $state({})

    function coldChatRetryStateKey(chaId: string, errorKey: string): string {
        return chaId + '::' + errorKey
    }

    async function retryColdChatLoad(chaId: string, errorKey: string, characterIndex: number, chatIndex: number) {
        const key = coldChatRetryStateKey(chaId, errorKey)
        coldChatRetryState[key] = 'pending'
        try {
            const result = await retryLegacyColdChatLoad(characterIndex, chatIndex)
            const state = legacyRetryStateFor(result)
            if (state) {
                coldChatRetryState[key] = state
            }
            else {
                delete coldChatRetryState[key]
            }
        }
        catch (error) {
            // retryLegacyColdChatLoad is not expected to throw (it catches
            // its own side-field merge failures internally), but a throw
            // here must never leave the button disabled forever on
            // 'pending', nor raise an unhandled rejection.
            console.error('Cold storage retry failed unexpectedly:', error)
            coldChatRetryState[key] = 'retryFailed'
        }
    }

    // Registers while the record on screen (not any other stored record) is
    // non-empty, driven from `$effect` tracking `shownDraft`'s own fields so
    // every exit path is covered -- its `messageInput`,
    // `messageInputTranslate` and `fileInput` are a single combined draft
    // here (unsent message text -- in either its normal or
    // auto-translate-input form -- and/or a staged attachment).
    const composerDraftKey = v4();
    $effect(() => {
        if (shownDraft.messageInput !== '' || shownDraft.messageInputTranslate !== '' || shownDraft.fileInput.length > 0) {
            registerDraft(composerDraftKey, COMPOSER_DRAFT_KIND);
            return () => unregisterDraft(composerDraftKey);
        }
    });
    onDestroy(() => {
        // Backstop alongside the `$effect` cleanup above -- `unregisterDraft` is a
        // safe no-op if the key was already removed.
        unregisterDraft(composerDraftKey);
    });

    function scrollToBottom() {
        chatsInstance?.scrollToLatestMessage();
    }
    $effect(() => {
        // A bookmark jump chosen while Settings is open waits for the return: the rows are not laid out before then.
        if(chatSurface.hidden){
            return
        }
        if(ScrollToMessageStore.value !== -1){
            const index = ScrollToMessageStore.value
            ScrollToMessageStore.value = -1
            scrollToMessage(index)
        }
    })

    async function scrollToMessage(index: number){
        // Every row stays laid out for the whole jump and two frames after it, so each scroll lands on measured rows.
        const releaseRows: () => void = chatsInstance?.holdRows?.() ?? (() => {})
        // Forces the loading of past messages not rendered on the screen
        isScrollingToMessage = true
        try {
            const totalMessages = currentChat.length
            const neededLoadPages = totalMessages - index + 5

            if(loadPages < neededLoadPages){
                loadPages = neededLoadPages
                await afterFlush()
            }

            let element: Element | null = null;
            // Poll for element existence (max 5 seconds)
            for(let i = 0; i < 50; i++){
                element = document.querySelector(`[data-chat-index="${index}"]`)
                if(element) break;
                await sleep(100)
            }

            const preIndex = Math.max(0, index - 3)
            const preElement = document.querySelector(`[data-chat-index="${preIndex}"]`)
            if(preElement){
                preElement.scrollIntoView({behavior: "instant", block: "start"})
            } else {
                element?.scrollIntoView({behavior: "instant", block: "start"})
            }
            await sleep(50)

            if(element){
                // Wait for images to load to prevent layout shift
                const chatContainer = document.querySelector('.default-chat-screen');
                if(chatContainer) {
                    const images = Array.from(chatContainer.querySelectorAll('img'));
                    const promises = images.map(img => {
                        if (img.complete) return Promise.resolve();
                        return new Promise(resolve => {
                            img.onload = () => resolve(null);
                            img.onerror = () => resolve(null);
                        });
                    });
                    // Wait for all images or timeout after 4 seconds
                    await Promise.race([
                        Promise.all(promises),
                        sleep(4000)
                    ]);
                }

                element.scrollIntoView({behavior: "instant", block: "start"})
                
                // Small delay and scroll again to ensure position is correct after any final layout adjustments
                await sleep(50)
                element.scrollIntoView({behavior: "instant", block: "start"})

                element.classList.add('ring-2', 'ring-borderc')
                setTimeout(() => {
                    element.classList.remove('ring-2', 'ring-borderc')
                }, 2000)
            }
        } finally {
            isScrollingToMessage = false
            releaseRowHoldAfterFrames(releaseRows, 2)
        }
    }

    // The live view of this component's own composer state that
    // src/ts/process/composerActions.svelte.ts reads and writes through: the
    // menu-close hook. The three text/file values are reached by key through
    // composerDrafts.svelte.ts, the alternative replies are siblings in the
    // chat's own tree (chatTree.ts), and auto mode's running state and the current
    // generation's abort controller are composerActions' own state, so none
    // of them live here.
    const composerSource: ComposerActionsSource = {
        closeMenu: () => { openMenu = false },
    }

    async function send(){
        return composerSend(composerSource)
    }
    async function sendContinue(){
        return composerSendContinue(composerSource)
    }
    async function reroll() {
        return composerReroll(composerSource)
    }
    async function unReroll() {
        return composerUnReroll(composerSource)
    }
    async function stepRow(index: number, expectedId: string | undefined, direction: 'back' | 'forward') {
        return composerStepSibling(composerSource, index, expectedId, direction)
    }
    async function branchRow(index: number, expectedId: string | undefined) {
        return composerBranchAt(composerSource, index, expectedId)
    }
    // The shown chat's own work decides Stop and Stop reaches that work only; work in another chat
    // leaves Send, typing and the tree controls alone.
    const shownOrigin = $derived(currentCharacter?.chaId && currentChatObj?.id ? { chaId: currentCharacter.chaId, chatId: currentChatObj.id } : null)
    const shownBusy = $derived(shownOrigin ? isComposerBusyIn(shownOrigin) : false)
    // A native reply the page no longer holds targets this chat: no unit holds it, but a send into it is refused.
    const shownNativeReply = $derived(shownOrigin ? nativeReplyRunsIn(shownOrigin) : false)
    const shownLocked = $derived(shownOrigin ? isComposerLockedIn(shownOrigin) : false)
    let slash = $state<{ handleKey: (event: KeyboardEvent) => boolean }>()
    let slashOpen = $state(false)
    let slashActiveId = $state<string | undefined>(undefined)
    const slashListId = `chat-slash-list-${composerUid}`
    // Only the refusal for a native reply re-lists; a unit that writes in the shown chat shows Stop and wins.
    relistWhileNativeBlocked(() => shownNativeReply && !shownBusy ? shownOrigin : null)
    // Rendered state of the tree controls; the composer's own gate still decides each press.
    const treeControlsBusy = () => shownOrigin ? isComposerBusyIn(shownOrigin) || nativeReplyRunsIn(shownOrigin) : false
    function abortChat(){
        if(shownOrigin){
            stopComposerWorkIn(shownOrigin)
            return
        }
        composerAbortChat()
    }
    async function runAutoMode() {
        return composerRunAutoMode(composerSource)
    }

    let { userIconPortrait, currentUsername, userIcon } = $derived.by(() => {
        const bindedPersona = DBState?.db?.characters?.[$selectedCharID]?.chats?.[DBState?.db?.characters?.[$selectedCharID]?.chatPage]?.bindedPersona

        if(bindedPersona){
            const persona = Array.isArray(DBState.db.personas) ? livePersona(DBState.db.personas.find((p) => p?.id === bindedPersona)) : null
            if(persona){
                return {
                    currentUsername: persona.name,
                    userIconPortrait: persona.largePortrait,
                    userIcon: persona.icon
                }
            }
        }

        const selected = DBState.db.personas?.[DBState.db.selectedPersona]
        return {
            currentUsername: DBState.db.username,
            userIconPortrait: selected?.largePortrait ?? false,
            userIcon: selected?.icon ?? DBState.db.userIcon
        }
    })

    let inputHeight = $state("44px")
    let inputEle:HTMLTextAreaElement = $state()
    let inputTranslateHeight = $state("44px")
    let inputTranslateEle:HTMLTextAreaElement = $state()

    function updateInputSizeAll() {
        updateInputSize()
        updateInputTranslateSize()
    }

    // Text and element each height was last fitted to: a new element (remount) or a text that
    // is not a plain append of the last one takes the full reset-and-measure path.
    let sizedInputEle: HTMLTextAreaElement | undefined
    let sizedInput: SizedState | null = null
    let sizedTranslateEle: HTMLTextAreaElement | undefined
    let sizedTranslate: SizedState | null = null

    function updateInputTranslateSize() {
        if(inputTranslateEle) {
            const text = untrack(() => shownDraft.messageInputTranslate)
            const prev = sizedTranslateEle === inputTranslateEle ? sizedTranslate : null
            const next = fitHeight(inputTranslateEle, prev, text, parseFloat(inputTranslateHeight))
            sizedTranslateEle = inputTranslateEle
            sizedTranslate = sizedState(inputTranslateEle, text)
            if(next !== null){
                inputTranslateHeight = next + "px"
                inputTranslateEle.style.height = inputTranslateHeight
            }
        }
    }
    function updateInputSize() {
        if(inputEle){
            const text = untrack(() => shownDraft.messageInput)
            const prev = sizedInputEle === inputEle ? sizedInput : null
            const next = fitHeight(inputEle, prev, text, parseFloat(inputHeight))
            sizedInputEle = inputEle
            sizedInput = sizedState(inputEle, text)
            if(next !== null){
                inputHeight = next + "px"
                inputEle.style.height = inputHeight
            }
        }
    }

    // Both textareas are sized to the shown record's text after any write
    // by anyone (typing, a put-back, a late result, a clear) and after a
    // record change or a remount -- no writer resizes an instance
    // itself, since the instance that started an operation may be gone by
    // the time it resolves. A plain `$effect`, not `$effect.pre`: `.pre`
    // would run before Svelte applies the bound value to the textarea's DOM
    // value, and so would measure the old text's scrollHeight.
    $effect(() => {
        void shownDraft.messageInput
        void shownDraft.messageInputTranslate
        updateInputSizeAll()
    });

    // A hidden textarea measures zero, so the sizes are taken again once on release. The page
    // size read at the hide is compared with the one at the release: an unchanged setting keeps
    // the pages the user scrolled to, a changed one resets them.
    let initialPagesAtHide = getInitialChatLoadPages(DBState.db)
    let wasSurfaceHidden = false
    $effect(() => {
        if(chatSurface.hidden){
            wasSurfaceHidden = true
            initialPagesAtHide = untrack(() => getInitialChatLoadPages(DBState.db))
            return
        }
        if(!wasSurfaceHidden){
            return
        }
        wasSurfaceHidden = false
        untrack(() => {
            const { next, lowered } = pagesOnReturn(loadPages, initialPagesAtHide, getInitialChatLoadPages(DBState.db))
            if(next !== loadPages){
                loadPages = next
            }
            if(lowered){
                windowResetToken += 1
            }
            updateInputSizeAll()
        })
    });

    async function updateInputTransateMessage(reverse: boolean) {
        const key = resolveDraftKeyForWrite()
        if(!key){
            return
        }
        return composerUpdateInputTransateMessage(key, reverse)
    }

    async function screenShot(){
        // Every row is laid out while the capture runs, so no row is captured blank.
        const releaseRows: () => void = chatsInstance?.holdRows?.() ?? (() => {})
        try {
            await runWithFullWindow(chatWindowPolicyInstance, () => loadPages, (v) => { loadPages = v }, async () => {
                const html2canvas = await import('html-to-image');
                const chats = document.querySelectorAll('.default-chat-screen .risu-chat')
                await runChatScreenshot<HTMLCanvasElement>({
                    rows: chats,
                    capture: (chat) => html2canvas.toCanvas(chat as HTMLElement),
                    merge: (captured) => {
                        const canvases = [...captured].reverse()

                        let mergedCanvas = document.createElement('canvas');
                        mergedCanvas.width = 0;
                        mergedCanvas.height = 0;
                        let mergedCtx = mergedCanvas.getContext('2d');

                        let totalHeight = 0;
                        let maxWidth = 0;
                        for(let i = 0; i < canvases.length; i++) {
                            let canvas = canvases[i];
                            totalHeight += canvas.height;
                            maxWidth = Math.max(maxWidth, canvas.width);

                            mergedCanvas.width = maxWidth;
                            mergedCanvas.height = totalHeight;
                        }

                        mergedCtx.fillStyle = 'var(--risu-theme-bgcolor)'
                        mergedCtx.fillRect(0, 0, maxWidth, totalHeight);
                        let indh = 0
                        for(let i = 0; i < canvases.length; i++) {
                            let canvas = canvases[i];
                            indh += canvas.height
                            mergedCtx.drawImage(canvas, 0, indh - canvas.height);
                            canvases[i].remove();
                        }

                        const png = Buffer.from(mergedCanvas.toDataURL('png').split(',').at(-1), 'base64')
                        mergedCanvas.remove();
                        return png
                    },
                    save: (png, aroundPicker) => downloadFile(`chat-${v4()}.png`, png, { aroundPicker }),
                })
            })
        } catch (error) {
            console.error(error)
            alertError(language.errors.screenshotFailed)
        } finally {
            releaseRowHoldAfterFrames(releaseRows, 2)
        }
    }

    
</script>



<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="w-full h-full relative" bind:this={rootEle} style={customStyle} onclick={() => {
    openMenu = false
}}>
    {#if $selectedCharID >= 0 && currentCharacter && !currentCharacter.coldstorage}
        <button type="button" class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-md focus:bg-selected focus:text-textcolor" onclick={() => { inputEle?.focus() }}>{language.classicChatSkipToMessageBox}</button>
        <button type="button" class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-md focus:bg-selected focus:text-textcolor" onclick={() => { rootEle?.querySelector<HTMLElement>('[data-part="chat-messages"]')?.focus({ preventScroll: true }) }}>{language.classicChatSkipToMessages}</button>
    {/if}
    {#if showNewMessageButton}
        {#if (DBState.db.newMessageButtonStyle === 'bottom-center' || !DBState.db.newMessageButtonStyle)}
            <button class="absolute bottom-16 left-1/2 -translate-x-1/2 bg-selected text-textcolor ring-1 ring-borderc px-4 py-2 rounded-full shadow-lg z-50 flex items-center gap-2 hover:ring-2 hover:ring-textcolor2 transition-colors" data-classic-tap onclick={scrollToBottom}>
                <ArrowDown size={16} aria-hidden="true" />
                <span>{language.newMessage}</span>
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'bottom-right'}
            <button class="absolute bottom-20 right-4 bg-selected text-textcolor ring-1 ring-borderc px-4 py-2 rounded-full shadow-lg z-50 flex items-center gap-2 hover:ring-2 hover:ring-textcolor2 transition-colors" data-classic-tap onclick={scrollToBottom}>
                <ArrowDown size={16} aria-hidden="true" />
                <span>{language.newMessage}</span>
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'bottom-left'}
            <button class="absolute bottom-20 left-4 bg-selected text-textcolor ring-1 ring-borderc px-4 py-2 rounded-full shadow-lg z-50 flex items-center gap-2 hover:ring-2 hover:ring-textcolor2 transition-colors" data-classic-tap onclick={scrollToBottom}>
                <ArrowDown size={16} aria-hidden="true" />
                <span>{language.newMessage}</span>
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'floating-circle'}
            <button class="absolute bottom-36 right-4 bg-selected text-textcolor ring-1 ring-borderc w-12 h-12 rounded-full shadow-lg z-50 flex items-center justify-center hover:ring-2 hover:ring-textcolor2 transition-colors" data-classic-tap onclick={scrollToBottom} aria-label={language.newMessage} title={language.newMessage}>
                <ArrowDown size={20} aria-hidden="true" />
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'right-center'}
            <button class="absolute top-1/2 right-2 -translate-y-1/2 bg-selected text-textcolor ring-1 ring-borderc px-2 py-3 rounded-l-lg shadow-lg z-50 flex flex-col items-center gap-1 hover:ring-2 hover:ring-textcolor2 transition-colors" data-classic-tap onclick={scrollToBottom}>
                <ArrowDown size={14} aria-hidden="true" />
                <span class="text-xs writing-mode-vertical">{language.newMessage}</span>
            </button>
        {/if}

        {#if DBState.db.newMessageButtonStyle === 'top-bar'}
            <button class="absolute top-2 left-1/2 -translate-x-1/2 bg-selected text-textcolor ring-1 ring-borderc px-6 py-1.5 rounded-full shadow-lg z-50 flex items-center gap-2 hover:ring-2 hover:ring-textcolor2 transition-colors text-sm" data-classic-tap data-classic-pill="top" onclick={scrollToBottom}>
                <ArrowDown size={14} aria-hidden="true" />
                <span>{language.newMessage}</span>
            </button>
        {/if}
    {/if}
    {#if isScrollingToMessage}
        <div class="absolute inset-0 z-50 flex items-center justify-center bg-black/50 text-white text-xl font-bold backdrop-blur-sm">
            {language.loadingEllipsis}
        </div>
    {/if}
    {#if $selectedCharID < 0}
        {#if $PlaygroundStore === 0}
            {@const plain = plainChatTarget()}
            {#if plain}
                {#key `${plain.chaId}/${plain.chatId}`}
                    <PlainChatView chaId={plain.chaId} chatId={plain.chatId} />
                {/key}
            {:else if utilityScreenMounts({ selectedCharID: $selectedCharID, playground: $PlaygroundStore, utilityOpen: $utilityOpen, pageMode: $pageStorageModeStore })}
                {#await loadUtilityScreen() then UtilityScreen}
                    <UtilityScreen />
                {:catch}
                    <!-- loadUtilityScreen already closed the screen and reported the failure -->
                {/await}
            {:else}
                <HomeShell />
            {/if}
        {:else}
            {#await loadPlaygroundMenu() then PlaygroundMenu}
                <PlaygroundMenu />
            {/await}
        {/if}
    {:else if !currentCharacter}
        <div class="h-full w-full"></div>
    {:else}
        <div class="h-full w-full flex flex-col">
        <header data-classic-header data-utility-waiting={parkedCount() > 0 ? '' : undefined} class="items-center gap-2 h-12 shrink-0 border-b border-darkborderc bg-bgcolor text-textcolor">
            {@render phoneHeaderToggle?.()}
            <span class="truncate min-w-0 grow text-lg">{currentCharacter.name}</span>
            <UtilityWaiting kind="pill" />
        </header>
        {#if currentCharacter.coldstorage}
        <!-- An archived placeholder holds no chat and no first messages: the chat below reads both. `changeChar`
             restores an archived character before it selects it, so only a selection written around it lands here. -->
        <div class="flex-1 min-h-0 flex items-center justify-center p-4 text-center text-textcolor2">{language.classicChatUnavailable}</div>
        {:else}
        <div class="flex-1 min-h-0 w-full flex flex-col-reverse overflow-y-auto relative default-chat-screen" onscroll={(e) => {
            // A hidden list reports zero metrics, which would read as scrolled to the top and grow the loaded pages.
            if(chatSurface.hidden){
                return
            }
            //@ts-expect-error scrollHeight/clientHeight/scrollTop don't exist on EventTarget, but target is HTMLElement here
            const scrolled = (e.target.scrollHeight - e.target.clientHeight + e.target.scrollTop)
            let grewWindow = false
            if(scrolled < 100 && DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.length > loadPages){
                loadPages += getAdditionalChatLoadPages(DBState.db)
                grewWindow = true
            }
            const chatTarget = e.target as HTMLElement;
            // With a fixed composer the message list is found by its data-part marker, never by position or class:
            // the optional rows around it (notice, translate, files, stickers) shift child indexes and share styling classes.
            const chatsContainer = ((DBState.db.fixedChatTextarea || touchInput()) && chatTarget.querySelector(':scope > [data-part="chat-messages"]')) || chatTarget.children[0];
            const lastEl = chatsContainer?.firstElementChild;
            const isAtBottom = lastEl ? lastEl.getBoundingClientRect().top <= chatTarget.getBoundingClientRect().bottom + 100 : true;
            if(isAtBottom){
                showNewMessageButton = false;
            }
            // Back at the latest messages, a window grown past the cap drops its oldest rows. The scroll origin is the
            // bottom, so the reader stays where they are, and the reset token is not bumped (no scroll signal).
            const trimmedPages = legacyTrimPages({
                loadPages,
                cap: legacyMountCap(getInitialChatLoadPages(DBState.db)),
                atBottom: isAtBottom,
                grew: grewWindow,
                editorsOpen: hasMessageEditorDrafts(),
                folded: chatFoldedStateMessageIndex.index !== -1,
                scrollingToMessage: isScrollingToMessage,
            })
            if(trimmedPages !== null){
                loadPages = trimmedPages
            }
        }}>
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div
                    data-classic-composer
                    ondragover={(event) => fileDragOver(event, shownLocked)}
                    ondrop={(event) => fileDrop(event, shownLocked, (accepted, skipped) => { void attachComposerBatch(composerSurface, resolveOriginHintForWrite, accepted, skipped) })}
                    bind:this={composerRow}
                    class="{DBState.db.fixedChatTextarea ? 'sticky pt-2 pb-2 right-0 bottom-0 bg-bgcolor' : 'relative mt-2 mb-2'} flex items-stretch w-full"
                    style="{DBState.db.fixedChatTextarea ? 'z-index:29;' : ''}"
            >
                {#if DBState.db.useChatSticker && currentCharacter.type !== 'group'}
                    <button type="button" onclick={()=>{toggleStickers = !toggleStickers}}
                         aria-label={language.chatShellStickers}
                         aria-pressed={toggleStickers}
                         class={"ml-4 flex justify-center items-center  w-12 h-12 rounded-md transition-colors text-textcolor "+(toggleStickers ? 'bg-selected ring-1 ring-borderc hover:ring-2' : 'bg-textcolor2 hover:bg-darkbutton')}>
                        <Laugh aria-hidden="true"/>
                    </button>
                {/if}

                <SlashSuggest bind:this={slash} bind:open={slashOpen} bind:activeId={slashActiveId} area={inputEle} text={shownDraft.messageInput} locked={shownLocked} surface="chat" owner={currentCharacter} origin={shownOrigin} listId={slashListId} onaccept={(next) => writeDraft((record) => { record.messageInput = next })} />
                <span id="{composerUid}-msg" class="sr-only">{language.chatShellMessage}</span>
                <textarea aria-label={language.chatShellMessage} aria-labelledby="{composerUid}-msg" aria-describedby="{composerUid}-msg" class="peer text-input-area focus:border-textcolor transition-colors outline-hidden text-textcolor p-2 min-w-0 border border-r-0 bg-transparent rounded-md rounded-r-none input-text text-xl grow ml-4 border-darkborderc resize-none overflow-y-hidden overflow-x-hidden max-w-full placeholder:text-sm"
                          bind:value={() => shownDraft.messageInput, (value) => writeDraft((record) => { record.messageInput = value })}
                          bind:this={inputEle}
                          readonly={shownLocked}
                          aria-autocomplete={slashOpen ? 'list' : undefined}
                          aria-controls={slashOpen ? slashListId : undefined}
                          aria-activedescendant={slashOpen ? slashActiveId : undefined}
                          onkeydown={(e) => {
                        if(slash?.handleKey(e)){
                            return
                        }
                        if(e.key.toLocaleLowerCase() === "enter" && !isImeComposing(e)){
                            if(DBState.db.sendWithEnter && (!e.shiftKey)){
                                send()
                                e.preventDefault()
                            }else if(!DBState.db.sendWithEnter && e.shiftKey){
                                send()
                                e.preventDefault()
                            }
                        }
                        if(e.key.toLocaleLowerCase() === "m" && (e.ctrlKey)){
                            reroll()
                            e.preventDefault()
                        }
                    }}
                          onpaste={(e) => {
                        // A readonly textarea still fires paste; the lock is
                        // checked here, when the paste starts, so a paste
                        // that started before the lock still lands its
                        // result once it resolves.
                        if(shownLocked){
                            return
                        }
                        const clipboard = e.clipboardData
                        const files = filesOfClipboard(clipboard)
                        if(files.length === 0){
                            return
                        }
                        const { accepted, skipped } = planFiles(files)
                        // A clipboard that also carries text keeps pasting it unless a file was taken.
                        if(accepted.length === 0 && Array.from(clipboard?.types ?? []).includes('text/plain')){
                            return
                        }
                        e.preventDefault()
                        void attachComposerBatch(composerSurface, resolveOriginHintForWrite, accepted, skipped)
                    }}
                          oninput={()=>{updateInputTransateMessage(false)}}
                          style:height={inputHeight}
                ></textarea>


                {#if shownBusy || doingChatInputTranslate}
                    <button
                            aria-label={language.chatShellStop}
                            class="peer-focus:border-textcolor  flex justify-center border-y border-darkborderc items-center text-textcolor p-3 hover:bg-borderc risu-hover-on-borderc transition-colors" onclick={abortChat}
                            style:height={inputHeight}
                    >
                        <div class="loadmove chat-process-stage-{processStageIn(shownOrigin)}" class:autoload={isAutoModeActive()} use:streamTextHold={{ origin: shownOrigin }}></div>
                    </button>
                {:else}
                    <button
                            onclick={send}
                            disabled={shownNativeReply}
                            aria-label={language.chatShellSend}
                            title={shownNativeReply ? language.chatShellSendWaitsForNativeReply : undefined}
                            aria-describedby={shownNativeReply ? 'chat-send-blocked-reason' : undefined}
                            class="flex justify-center border-y border-darkborderc items-center text-textcolor p-3 peer-focus:border-textcolor hover:bg-borderc risu-hover-on-borderc transition-colors button-icon-send disabled:opacity-50"
                            style:height={inputHeight}
                    >
                        <Send aria-hidden="true" />
                    </button>
                    {#if shownNativeReply}<span id="chat-send-blocked-reason" hidden>{language.chatShellSendWaitsForNativeReply}</span>{/if}
                {/if}
                {#if DBState.db.characters[$selectedCharID]?.chaId !== '§playground'}
                    <button
                            onclick={(e) => {
                            openMenu = !openMenu
                            e.stopPropagation()
                        }}
                            aria-label={language.menu}
                            aria-expanded={openMenu}
                            class="peer-focus:border-textcolor mr-2 flex border-y border-r border-darkborderc justify-center items-center text-textcolor p-3 rounded-r-md hover:bg-borderc risu-hover-on-borderc transition-colors"
                            style:height={inputHeight}
                    >
                        <MenuIcon aria-hidden="true" />
                    </button>
                {:else}
                    <button type="button" onclick={(e) => {
                        DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.push({
                            role: 'char',
                            data: ''
                        })
                        DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage] = DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage]
                    }}
                         aria-label={language.playgroundAddReplyMessage}
                         class="peer-focus:border-textcolor mr-2 flex border-y border-r border-darkborderc justify-center items-center text-textcolor p-3 rounded-r-md hover:bg-borderc risu-hover-on-borderc transition-colors"
                         style:height={inputHeight}
                    >
                        <Plus aria-hidden="true" />
                    </button>
                {/if}
            </div>
            <!-- The container is flex-col-reverse, so this sibling of the input row sits directly above the composer. The key is block identity only: a chat switch remounts the notice, so the instance that showed it is gone. -->
            {#key chatWindowKey(currentCharacter?.chaId, currentCharacter?.chats?.[currentCharacter.chatPage])}<NotificationsOffNotice />{/key}
            {#key chatWindowKey(currentCharacter?.chaId, currentCharacter?.chats?.[currentCharacter.chatPage])}<ReplyRunningNotice character={currentCharacter} />{/key}
            <ChatAutoApproveNotice character={currentCharacter} />
            {#if DBState.db.useAutoTranslateInput && DBState.db.characters[$selectedCharID]?.chaId !== '§playground'}
                <div class="flex items-center mt-2 mb-2">
                    <label for='messageInputTranslate' class="text-textcolor ml-4">
                        <LanguagesIcon aria-hidden="true" />
                        <span id="{composerUid}-tr" class="sr-only">{language.autoTranslateInput}</span>
                    </label>
                    <textarea id = 'messageInputTranslate' aria-labelledby="{composerUid}-tr" aria-describedby="{composerUid}-tr" class="text-textcolor rounded-md p-2 min-w-0 bg-transparent input-text text-xl grow ml-4 mr-2 border-darkbutton resize-none focus:bg-selected overflow-y-hidden overflow-x-hidden max-w-full"
                              bind:value={() => shownDraft.messageInputTranslate, (value) => writeDraft((record) => { record.messageInputTranslate = value })}
                              bind:this={inputTranslateEle}
                              readonly={shownLocked}
                              onkeydown={(e) => {
                            if(e.key.toLocaleLowerCase() === "enter" && (!e.shiftKey) && !isImeComposing(e)){
                                if(DBState.db.sendWithEnter){
                                    send()
                                    e.preventDefault()
                                }
                            }
                            if(e.key.toLocaleLowerCase() === "m" && (e.ctrlKey)){
                                reroll()
                                e.preventDefault()
                            }
                        }}
                              oninput={()=>{updateInputTransateMessage(true)}}
                              placeholder={language.enterMessageForTranslateToEnglish}
                              style:height={inputTranslateHeight}
                    ></textarea>
                </div>
            {/if}

            {#if shownAttachments.length > 0}
                <div data-part="chat-composer-attaching" class="flex items-center ml-4 flex-wrap gap-2 p-2 m-2">
                    {#each shownAttachments as attachment (attachment.token)}
                        {@const text = language.chatShellAttachingFile(attachment.name, attachmentMiB(attachment.written), attachmentMiB(attachment.total))}
                        <span data-part="chat-attaching-chip" role="progressbar" aria-valuemin={0} aria-valuemax={attachment.total} aria-valuenow={attachment.written} aria-valuetext={text} class="inline-block max-w-full truncate p-2 border border-darkborderc rounded-md text-textcolor2 bg-darkbg">{text}</span>
                    {/each}
                </div>
            {/if}

            {#if shownDraft.fileInput.length > 0}
                <div class="flex items-center ml-4 flex-wrap p-2 m-2 border-darkborderc border rounded-md">
                    {#each shownDraft.fileInput as file, i}
                        {#await warnOnReject('DefaultChatScreen: draft attachment rejected', getInlayDraftPreview(file)) then preview}
                            <div class="relative">
                                {#if preview === null}
                                    <div class="max-w-24 max-h-24">{file}</div>
                                {:else if preview.kind === 'file'}
                                    <div class="max-w-48 p-2 border border-darkborderc rounded-md text-textcolor2 break-all">
                                        <div>{preview.name}</div>
                                        {#if preview.size !== null}
                                            <div class="text-sm">{formatMiB(preview.size)}</div>
                                        {/if}
                                    </div>
                                {:else if preview.type === 'image'}
                                    <img src={preview.url} alt={language.uiCommon.inlayAlt} class="max-w-48 max-h-48 border border-darkborderc">
                                {:else if preview.type === 'video'}
                                    <video controls class="max-w-48 max-h-48 border border-darkborderc">
                                        <source src={preview.url} />
                                        <track kind="captions" />
                                        {language.uiCommon.videoTagUnsupported}
                                    </video>
                                {:else}
                                    <audio controls class="max-w-48 max-h-24 border border-darkborderc">
                                        <source src={preview.url} />
                                        {language.uiCommon.audioTagUnsupported}
                                    </audio>
                                {/if}
                                <button class="absolute -right-1 -top-1 p-1 bg-darkbg text-textcolor rounded-md transition-colors hover:text-draculared focus:text-draculared" data-classic-tap onclick={() => {
                                    const id = file
                                    writeDraft((record) => { record.fileInput.splice(i, 1) })
                                    warnOnReject('DefaultChatScreen: draft render release failed', forgetInlayRender(id))
                                }} aria-label={language.chatShellRemoveAttachment}>
                                    <XIcon size={18} aria-hidden="true" />
                                </button>
                            </div>
                        {:catch}
                            <div class="relative">
                                <div class="max-w-24 max-h-24">{file}</div>
                                <button class="absolute -right-1 -top-1 p-1 bg-darkbg text-textcolor rounded-md transition-colors hover:text-draculared focus:text-draculared" data-classic-tap onclick={() => {
                                    const id = file
                                    writeDraft((record) => { record.fileInput.splice(i, 1) })
                                    warnOnReject('DefaultChatScreen: draft render release failed', forgetInlayRender(id))
                                }} aria-label={language.chatShellRemoveAttachment}>
                                    <XIcon size={18} aria-hidden="true" />
                                </button>
                            </div>
                        {/await}
                    {/each}
                </div>

            {/if}

            {#if toggleStickers}
                <div class="ml-4 flex flex-wrap">
                    <AssetInput currentCharacter={currentCharacter} onSelect={(additionalAsset)=>{
                        if(shownLocked){
                            return
                        }
                        let fileType = 'img'
                        if(additionalAsset.length > 2 && additionalAsset[2]) {
                            const fileExtension = additionalAsset[2]
                            if(fileExtension === 'mp4' || fileExtension === 'webm')
                                fileType = 'video'
                            else if(fileExtension === 'mp3' || fileExtension === 'wav')
                                fileType = 'audio'
                        }
                        writeDraft((record) => {
                            record.messageInput += `<span class='notranslate' translate='no'>{{${fileType}::${additionalAsset[0]}}}</span> *${additionalAsset[0]} added*`
                        })
                    }}/>
                </div>
            {/if}

            {#if DBState.db.useAutoSuggestions}
                <Suggestion messageInput={(msg)=>writeDraft((record) => { record.messageInput = (
                    (DBState.db.subModel === "textgen_webui" || DBState.db.subModel === "mancer" || DBState.db.subModel.startsWith('local_')) && DBState.db.autoSuggestClean
                    ? msg.replace(/ +\(.+?\) *$| - [^"'*]*?$/, '')
                    : msg
                ) })} {send}/>
            {/if}

            {#if chatPanelStore.length > 0}
                <div class="mx-4 my-2 flex flex-col gap-2">
                    {#each chatPanelStore as panel (panel.id)}
                        <section class="rounded-md border border-darkborderc bg-darkbg/80 p-3 text-textcolor" style="contain: paint; isolation: isolate;" data-plugin-chat-panel={panel.id}>
                            <div class={panel.className ?? ''} data-plugin-chat-panel-body>
                                {@html panel.html}
                            </div>
                        </section>
                    {/each}
                </div>
            {/if}

            {#if showOnboardingBanner}
                <div data-part="chat-onboarding-banner" class="mx-4 my-2 flex justify-center">
                    <button
                        class="w-full max-w-xl min-h-11 flex items-center gap-3 px-4 py-3 rounded-md border border-darkborderc bg-darkbg text-left text-textcolor hover:bg-selected transition-colors"
                        data-classic-tap
                        onclick={openOnboarding}
                    >
                        <CompassIcon size={20} class="shrink-0 text-textcolor2" aria-hidden="true" />
                        <span class="flex flex-col min-w-0 flex-1">
                            <span class="text-sm font-semibold">{language.charOnboardingAvailable}</span>
                            <span class="text-xs text-textcolor2">{language.charOnboardingAvailableDesc}</span>
                        </span>
                        <ChevronRightIcon size={18} class="shrink-0 text-textcolor2" aria-hidden="true" />
                    </button>
                </div>
            {/if}

            {#if DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message?.[0]?.data?.startsWith(coldStorageHeader)  }
                {#await preLoadChat($selectedCharID, DBState.db.characters[$selectedCharID].chatPage)}
                    <div class="w-full flex justify-center text-textcolor2 italic mb-12">
                        {language.loadingChatData}
                    </div>
                {:then a}
                    {@const coldNotice = coldChatNoticeText(a, DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message[0]?.data?.slice(coldStorageHeader.length) ?? '')}
                    {#if coldNotice !== null}
                        <div class="w-full flex justify-center text-textcolor2 italic mb-12">
                            {coldNotice}
                        </div>
                    {:else}
                        <div></div>
                    {/if}
                {/await}
            {:else}

            {#if chatFoldedStateMessageIndex.index !== -1}
                <div class="w-full flex justify-center max-w-full p-4">
                    <Button className="max-w-xl w-full" onclick={() => {
                        loadPages += chatFoldedStateMessageIndex.index + 1
                        chatFoldedState.data = null
                    }}>
                        {language.loadMore}
                    </Button>
                </div>
            {/if}

            {#if matchColdStorageLoadErrorKey(currentChat[0]?.data)}
                {@const legacyErrorKey = matchColdStorageLoadErrorKey(currentChat[0]?.data)}
                {@const legacyRetryStateKey = coldChatRetryStateKey(currentCharacter?.chaId ?? '', legacyErrorKey ?? '')}
                {@const legacyRetryStatus = coldChatRetryState[legacyRetryStateKey]}
                {@const legacyView = legacyRetryView(legacyRetryStatus, getPageStorageMode().kind === 'store2')}
                <!-- CHORE-07 stage 7c-2: this chat hit a failed cold read
                    before stage 7b shipped, and its message[0] still holds
                    the pre-7b error text rather than a live pointer. The
                    chat itself stays visible and usable below -- this is
                    just a small notice with a Retry button. -->
                <div class="w-full flex flex-col items-center gap-2 text-textcolor2 italic mb-4 px-4 text-center">
                    <p>{legacyView.text}</p>
                    {#if legacyView.detail !== null}
                        <p class="text-xs">{legacyView.detail}</p>
                    {/if}
                    {#if legacyView.showRetry}
                        <Button
                            disabled={legacyRetryStatus === 'pending' || shownBusy}
                            onclick={() => retryColdChatLoad(
                                currentCharacter?.chaId ?? '',
                                legacyErrorKey ?? '',
                                $selectedCharID,
                                currentCharacter?.chatPage ?? 0,
                            )}
                        >
                            {language.errors.coldStorageLegacyChatRetryButton}
                        </Button>
                    {/if}
                </div>
            {/if}

            <Chats
                bind:this={chatsInstance}
                messages={currentChat}
                loadPages={loadPages}
                windowResetToken={windowResetToken}
                onReroll={reroll}
                unReroll={unReroll}
                onStep={stepRow}
                onBranch={branchRow}
                getBusy={treeControlsBusy}
                currentCharacter={currentCharacter}
                currentUsername={currentUsername}
                userIcon={userIcon}
                userIconPortrait={userIconPortrait}
                bind:hasNewUnreadMessage={showNewMessageButton}
            />

            {#if currentChat.length === 0 && (currentCharacter.type === 'group' || currentCharacter.chaId === '§playground')}
                <div data-classic-empty class="ml-auto mr-auto mt-4 mb-2 text-center text-textcolor2 max-w-2/3 wrap-break-word">
                    <div>{language.classicChatEmpty}</div>
                    <div class="text-sm">{language.classicChatEmptyHint}</div>
                </div>
            {/if}

            {#if DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.length <= loadPages}
                {#if DBState.db.characters[$selectedCharID].type !== 'group' }
                    {#key chatSurface.rebuildEpoch}
                    <Chat
                        surface={true}
                        character={createSimpleCharacter(DBState.db.characters[$selectedCharID])}
                        name={DBState.db.characters[$selectedCharID].name}
                        message={firstMessageOf(DBState.db.characters[$selectedCharID], DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage])}
                        role='char'
                        img={lookups.get('firstMessage', DBState.db.characters[$selectedCharID].image, 'css')}
                        idx={-1}
                        altGreeting={DBState.db.characters[$selectedCharID].alternateGreetings.length > 0}
                        largePortrait={DBState.db.characters[$selectedCharID].largePortrait}
                        firstMessage={true}
                        onReroll={() => {
                            const cha = DBState.db.characters[$selectedCharID]
                            const chat = DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage]
                            if(cha.type !== 'group'){
                                chat.fmIndex = nextFirstMessageIndex(cha, chat, 1)
                            }
                            DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage] = chat
                        }}
                        unReroll={() => {
                            const cha = DBState.db.characters[$selectedCharID]
                            const chat = DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage]
                            if(cha.type !== 'group'){
                                chat.fmIndex = nextFirstMessageIndex(cha, chat, -1)
                            }
                            DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage] = chat
                        }}
                        isLastMemory={false}
                        currentPage={firstMessageIndexOf(DBState.db.characters[$selectedCharID], DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage]) + 2}
                        totalPages={DBState.db.characters[$selectedCharID].alternateGreetings.length + 1}

                    />
                    {/key}
                    {#if (aiLawApplies() && DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.length === 0)}
                        <div class="ml-auto mr-auto mt-4 text-textcolor2 italic max-w-2/3 wrap-break-word text-center">
                            {language.aiGenerationWarning}
                        </div>
                    {/if}
                    {#if !DBState.db.characters[$selectedCharID].removedQuotes && DBState.db.characters[$selectedCharID].creatorNotes.length >= 2}
                        <CreatorQuote quote={DBState.db.characters[$selectedCharID].creatorNotes} onRemove={() => {
                            const cha = DBState.db.characters[$selectedCharID]
                            if(cha.type !== 'group'){
                                cha.removedQuotes = true
                            }
                            DBState.db.characters[$selectedCharID] = cha
                        }} />
                    {/if}
                {/if}
            {/if}

            {/if}

            {#if openMenu}
                <div data-classic-menu style={composerHeight > 0 ? `--classic-composer-h:${composerHeight}px` : undefined} class="{DBState.db.fixedChatTextarea ? 'fixed' : 'absolute'} right-2 bottom-16 p-5 bg-darkbg flex flex-col gap-3 text-textcolor rounded-md" onclick={(e) => {
                    e.stopPropagation()
                }}>
                    {#if DBState.db.characters[$selectedCharID].type === 'group'}
                        <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={runAutoMode}>
                            <DicesIcon aria-hidden="true" />
                            <span class="ml-2">{language.autoMode}</span>
                        </div>
                    {/if}

                    
                    <!-- svelte-ignore block_empty -->
                    {#if canChatSpeak(DBState.db.characters[$selectedCharID], (id) => findCharacterbyId(id))}
                        <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={() => {
                            stopTTS()
                        }}>
                            <MicOffIcon aria-hidden="true" />
                            <span class="ml-2">{language.ttsStop}</span>
                        </div>
                    {/if}

                    <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors"
                        class:text-textcolor2={(DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.length < 2) || (DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message[DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.length - 1].role !== 'char')}
                        onclick={() => {
                            if((DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.length < 2) || (DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message[DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].message.length - 1].role !== 'char')){
                                return
                            }
                            sendContinue();
                        }}
                    >
                        <StepForwardIcon aria-hidden="true" />
                        <span class="ml-2">{language.continueResponse}</span>
                    </div>


                    {#if DBState.db.showMenuChatList}
                        <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={() => {
                            openChatList = true
                            openMenu = false
                        }}>
                            <DatabaseIcon aria-hidden="true" />
                            <span class="ml-2">{language.chatList}</span>
                        </div>
                    {/if}

                    
                    {#if DBState.db.enableRisuaiProTools}
                        <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={() => {
                            easyPanelStore.open = !easyPanelStore.open
                        }}>
                            <SparkleIcon aria-hidden="true" />
                            <span class="ml-2">{language.easyPanel}</span>
                        </div>
                    {/if}

                    {#each additionalChatMenu as menu}
                        <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={() => {
                            menu.callback()
                            openMenu = false
                        }}>
                            <PluginDefinedIcon ico={menu} />
                            <span class="ml-2">{menu.name}</span>
                        </div>
                    {/each}

                    {#if DBState.db.showMenuHypaMemoryModal}
                        {#if chroMemoryOn(DBState.db) || (lv.supaModelType !== 'none' && lv.hypav2) || lv.hypaV3}
                            <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={() => {
                                if (chroMemoryOn(DBState.db)) {
                                    $hypaV3ModalOpen = true
                                } else if (lv.hypav2) {
                                    DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].hypaV2Data ??= {
                                        lastMainChunkID: 0,
                                        mainChunks: [],
                                        chunks: [],
                                    }
                                    showHypaV2Alert();
                                } else if (lv.hypaV3) {
                                    $hypaV3ModalOpen = true
                                }

                                openMenu = false
                            }}>
                                <BrainIcon aria-hidden="true" />
                                <span class="ml-2">
                                    {chroMemoryOn(DBState.db) ? language.chroMemoryModal : lv.hypav2 ? language.hypaMemoryV2Modal : language.hypaMemoryV3Modal}
                                </span>
                            </div>
                        {/if}
                    {/if}
                    
                    {#if DBState.db.translator !== ''}
                        <div class={"flex items-center cursor-pointer "+ (DBState.db.useAutoTranslateInput ? 'bg-selected rounded-sm ring-1 ring-borderc px-1 -mx-1':'lg:hover:text-textcolor2')} onclick={() => {
                            DBState.db.useAutoTranslateInput = !DBState.db.useAutoTranslateInput
                        }}>
                            <GlobeIcon aria-hidden="true" />
                            <span class="ml-2">{language.autoTranslateInput}</span>
                        </div>
                        
                    {/if}
            
                    <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={() => {
                        screenShot()
                    }}>
                        <CameraIcon aria-hidden="true" />
                        <span class="ml-2">{language.screenshot}</span>
                    </div>

                    <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={async () => {
                        if(shownLocked){
                            return
                        }
                        // The key is captured here, at the start, so the
                        // result lands in the chat this Post File began in,
                        // even when a switch moves a different chat on
                        // screen before it resolves.
                        const key = resolveDraftKeyForWrite()
                        const hint = resolveOriginHintForWrite()
                        const results = await trackChatFileUpload(() => trackChatFileAttachment(key, (report) => postChatFile(composerDrafts.peek(key).messageInput, key, hint, report)))
                        if(!results) return
                        writeDraftAt(key, (record) => {
                            for(const res of results){
                                if(res?.type === 'asset'){
                                    record.fileInput.push(res.data)
                                }
                                if(res?.type === 'text'){
                                    record.messageInput += `{{file::${res.name}::${res.data}}}`
                                }
                            }
                        })
                    }}>

                        <ImagePlusIcon aria-hidden="true" />
                        <span class="ml-2">{language.postFile}</span>
                    </div>


                    <div class={"flex items-center cursor-pointer "+ (DBState.db.useAutoSuggestions ? 'bg-selected rounded-sm ring-1 ring-borderc px-1 -mx-1':'lg:hover:text-textcolor2')} onclick={async () => {
                        DBState.db.useAutoSuggestions = !DBState.db.useAutoSuggestions
                    }}>
                        <ReplyIcon aria-hidden="true" />
                        <span class="ml-2">{language.autoSuggest}</span>
                    </div>


                    <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={() => {
                        DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].modules ??= []
                        openModuleList = true
                        openMenu = false
                    }}>
                        <PackageIcon aria-hidden="true" />
                        <span class="ml-2">{language.modules}</span>
                    </div>

                    {#if onboardingEntry}
                        <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={openOnboarding}>
                            <CompassIcon aria-hidden="true" />
                            <span class="ml-2">{language.charOnboarding}</span>
                        </div>
                    {/if}

                    {#if DBState.db.sideMenuRerollButton}
                        <div class="flex items-center cursor-pointer hover:text-textcolor2 transition-colors" onclick={reroll}>
                            <RefreshCcwIcon aria-hidden="true" />
                            <span class="ml-2">{language.reroll}</span>
                        </div>
                    {/if}
                </div>

            {/if}
        </div>
        {/if}
        </div>

    {/if}
</div>

{#if additionalFloatingActionButtons.length > 0 || showOnboardingFloat}
    <div class="fixed top-4 right-4 flex flex-col items-end gap-3 z-50">
        {#if showOnboardingFloat && onboardingEntry && currentCharacter?.type === 'character'}
            <div data-part="chat-onboarding-float">
                <OnboardingFloatingButton
                    char={currentCharacter}
                    onboarding={onboardingEntry}
                    onclick={openOnboarding}
                    buttonClass="min-h-11 bg-selected text-textcolor ring-1 ring-borderc px-4 py-2 rounded-full shadow-lg flex items-center gap-2 hover:ring-2 hover:ring-textcolor2 transition-colors"
                />
            </div>
        {/if}
        {#each additionalFloatingActionButtons as button}
            <button aria-label={button.name} class="bg-selected text-textcolor ring-1 ring-borderc px-4 py-2 rounded-full shadow-lg flex items-center gap-2 hover:ring-2 hover:ring-textcolor2 transition-colors" onclick={() => {
                button.callback()
            }}>
                <PluginDefinedIcon ico={button} />
            </button>
        {/each}
    </div>
{/if}
<style>

    .chat-process-stage-1{
        border-top: 0.4rem solid #60a5fa;
        border-left: 0.4rem solid #60a5fa;
    }

    .chat-process-stage-2{
        border-top: 0.4rem solid #db2777;
        border-left: 0.4rem solid #db2777;
    }

    .chat-process-stage-3{
        border-top: 0.4rem solid #34d399;
        border-left: 0.4rem solid #34d399;
    }

    .chat-process-stage-4{
        border-top: 0.4rem solid #8b5cf6;
        border-left: 0.4rem solid #8b5cf6;
    }

    .autoload{
        border-top: 0.4rem solid #10b981;
        border-left: 0.4rem solid #10b981;
    }

    :global(html.rm) .loadmove, :global(html[data-low-power]) .loadmove, :global(html.nexus-low-power) .loadmove {
        animation: none;
    }

    @keyframes spin {
        
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
    }
</style>
