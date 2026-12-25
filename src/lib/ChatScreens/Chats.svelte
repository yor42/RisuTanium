<script lang="ts">
    import type { character, groupChat, Message, StreamingDisplayOptimizationMode } from 'src/ts/storage/database.svelte';
    import { mount, onDestroy, unmount, untrack } from 'svelte';
    import ChatMessageBoundary from './ChatMessageBoundary.svelte';
    import { language } from 'src/lang';
    import { useCharImageLookups } from 'src/ts/media/charImageLookups';
    import { createSimpleCharacter, DBState, selectedCharID, ReloadChatPointer } from 'src/ts/stores.svelte';
    import { chatFoldedStateMessageIndex } from 'src/ts/globalApi.svelte';
    import { get } from 'svelte/store';
    import { isActiveStreamReply } from 'src/ts/process/activeStreams';
    import { isNativeReplyRunning } from 'src/ts/nativeReply/runningReplies.svelte';
    import { createMountHolders, type MountHolderRun } from './chatMountHolders';
    import { treeView } from 'src/ts/process/chatTreeView';
    import { chatSurface, isChatSurfaceInstalled, onSurfaceHiding } from './chatSurface.svelte';
    import { scopeOf } from './chatBodyRenderCache';
    import { holdWarmAsks } from './deferredAssetImages';
    import { holdRowLayout, holdUntilRowsRendered, keepRowHeight, releaseRowHoldAfterFrames } from 'src/ts/gui/legacyRowVisibility';
    import { forgetRows } from 'src/ts/gui/rowBodySettle';

    const getCurrentChatRoomId = () => {
        const charId = get(selectedCharID);
        if (charId < 0) return null;
        const char = DBState.db.characters[charId];
        if (!char) return null;
        return char.chats?.[char.chatPage]?.id ?? null;
    };

    let {
        messages,
        currentCharacter,
        onReroll,
        unReroll,
        currentUsername,
        userIcon,
        loadPages,
        windowResetToken = 0,
        userIconPortrait,
        hasNewUnreadMessage = $bindable(false),
        onStep = undefined,
        onBranch = undefined,
        getBusy = undefined
    }:{
        messages: Message[]
        currentCharacter: character|groupChat
        onReroll: () => void
        unReroll: () => void
        currentUsername: string
        userIcon: string
        loadPages: number
        windowResetToken?: number
        userIconPortrait?: boolean
        hasNewUnreadMessage?: boolean
        onStep?: (index: number, expectedId: string | undefined, direction: 'back' | 'forward') => void
        onBranch?: (index: number, expectedId: string | undefined) => void
        getBusy?: () => boolean
    } = $props();

    // One sibling view per chat, rebuilt when the path ids or `alt` change. Rows read it through
    // `getTreeView` at render time, so no tree data enters the row hash and no row remounts for it.
    // The rows are separate effect roots, so one can re-read this after the selection was cleared and before
    // this list is torn down; a missing character then has no tree view instead of throwing.
    const chatTreeView = $derived.by(() => {
        const chat = currentCharacter?.chats?.[currentCharacter.chatPage];
        return chat ? treeView(chat) : null;
    });
    const getTreeView = () => chatTreeView;

    // Stage A (A-lite) of the chat-list-window plan: bumped by
    // DefaultChatScreen only when a chat-window reset lowered loadPages.
    // Not reactive state -- it's plain instance-local bookkeeping,
    // read and written only from inside the $effect below. Initialized from
    // the prop's value at component creation, so a freshly mounted Chats
    // (e.g. after a cold-storage switch destroys the old one) never replays a
    // stale scroll for a token bump it wasn't present for.
    let lastHandledResetToken = untrack(() => windowResetToken);

    // Without an installed surface this list behaves as it always did. With one, the rows are surface rows, the
    // effect below does no row work while Settings covers the chat, and a rebuild return replaces every row.
    const surfaceInstalled = isChatSurfaceInstalled();
    let lastRebuildEpoch = surfaceInstalled ? untrack(() => chatSurface.rebuildEpoch) : 0;

    let chatBody: HTMLDivElement;

    // The character and user icons are read through holds that last as long as this list.
    const lookups = useCharImageLookups();

    // The same identity the render cache scopes a chat by; null when no chat is selected.
    const ownerKey = (): string | null => {
        const charId = get(selectedCharID);
        if (charId < 0) return null;
        const char = DBState.db.characters[charId];
        if (!char) return null;
        return scopeOf(char.chaId, char.chats?.[char.chatPage]?.id, char.chatPage);
    };

    // The list's position and owner as Settings hid the chat, while it was still laid out. The first visible run after
    // the hide takes and clears it; a rebuild return restores only this value, and only for the same owner, because
    // anything read later sees rows the release flush has already changed.
    let hideCapture: { top: number, owner: string | null } | null = null;
    // Rows stay laid out from the hide until two frames after the return restored the position, so they are measured
    // at their real size. A plain variable on purpose: nothing renders from it.
    let surfaceRowHold: (() => void) | null = null;
    // The holds of runs that mounted older rows, open until those rows have rendered; destroying the list ends them.
    const rowHolds = new Set<{ cancel(): void }>();
    // The heights kept for rows that replaced another row and have not rendered yet; destroying the list ends them.
    const keptHeights = new Set<{ cancel(): void }>();
    // Width-change holds waiting for their frames.
    const widthHolds = new Set<() => void>();
    if(surfaceInstalled){
        const stopCapturing = onSurfaceHiding(() => {
            const host = chatBody?.parentElement ?? null;
            hideCapture = host ? { top: host.scrollTop, owner: ownerKey() } : null;
            surfaceRowHold?.();
            surfaceRowHold = chatBody ? holdRowLayout(chatBody) : null;
        });
        onDestroy(stopCapturing);
    }

    let hashes: Set<number> = new Set();
    // The inputs of each row's hash as of the previous run, by row index. A row whose inputs are all unchanged reuses its
    // hash instead of walking its text again, so a streamed chunk costs a walk of the changed row only. `msg` is the
    // message object the entry was made for, and `streamCarry` marks a hash that the streaming tail carries in place
    // while its text changes: such an entry is never reused as a plain memo hit.
    type HashMemoEntry = { data: string, id: string, tail: string, hash: number, streamCarry: boolean, msg: Message };
    let hashMemo: Map<number, HashMemoEntry> = new Map();
    type ChatInstance = {
        updateStreamingDisplay?: (state: {
            isOptimizedStreamingMessage: boolean
            streamingOptimizationMode: StreamingDisplayOptimizationMode
            rawStreamingText: string
            message?: string
            translationHold?: boolean
        }) => void
        isTranslatedView?: () => boolean
        updateExpectedId?: (id: string | undefined) => void
    }
    let mountInstances: Map<number, ChatInstance> = new Map();
    // Every run of the effect below that mounts anything mounts all of its roots under one holder, so
    // each run adds at most one child effect to the effect and the roots of a run stay children of one parent.
    const mountHolders = createMountHolders<number>();

    //Non-cryptographic hash function to generate a unique hash for each message
    function hashCode(str:string):number {
        let hash = 0;
        for (let i = 0, len = str.length; i < len; i++) {
            let chr = str.charCodeAt(i);
            hash = (hash << 5) - hash + chr;
            hash |= 0; // Convert to 32bit integer
        }
        if(hash == 0){
            hash = 1; // Ensure hash is not zero
        }
        return hash;
    }

    // The height of the mounted row with this hash; 0 when there is none or it has no layout.
    const rowHeight = (hash: number): number => chatBody.querySelector(`[x-hashed="${hash}"]`)?.getBoundingClientRect().height ?? 0;

    // Focus inside a row that is about to go (a tapped card button) is released while the list is whole. A browser can lay out the
    // page when it removes a focused node, and with the row half gone the scroller loses the reader's position. The focus
    // could not survive the removal anyway. Untracked, so a blur handler adds no dependency to the caller's effect.
    const releaseFocusIn = (removed: Set<number>) => untrack(() => {
        const active: (Element & Partial<HTMLOrSVGElement>) | null = document.activeElement;
        const row = active?.closest('[x-hashed]');
        if(row && chatBody.contains(row) && removed.has(Number(row.getAttribute('x-hashed')))){
            active?.blur?.();
        }
    });

    // `sameChat`: the previous run showed this chat too, so a row mounted at an index that already had one replaces it.
    const updateChatBody = (sameChat: boolean) => {
        // A character removed while this list is still mounted leaves nothing to render; the parent tears the list down.
        if(!chatBody || !currentCharacter){
            return
        }

        let nextHash = 0;
        let currentHashes: Set<number> = new Set();
        // Both slots are asked on every run, so a changed image replaces the old hold and kept rows follow to the new one.
        const charImage = lookups.get('char', currentCharacter.image, 'css')
        const userImage = lookups.get('user', userIcon, 'css')
        const simpleChar = createSimpleCharacter(currentCharacter);
        let loadStart = messages.length - 1
        let loadEnd = messages.length - loadPages
        const currentChat = currentCharacter.chats?.[currentCharacter.chatPage]
        const configuredPerformanceMode = DBState.db.streamingDisplayOptimizationMode ?? 'off';
        const performanceMode = currentChat?.isStreaming
            ? currentChat.activeStreamingDisplayOptimizationMode ?? configuredPerformanceMode
            : configuredPerformanceMode
        const activeStreamingIndex = performanceMode !== 'off' && currentChat?.isStreaming
            ? messages.length - 1
            : -1

        if(chatFoldedStateMessageIndex.index !== -1){
            loadStart = chatFoldedStateMessageIndex.index
            loadEnd = Math.max(0, chatFoldedStateMessageIndex.index - loadPages)
        }

        const nextHashMemo: Map<number, HashMemoEntry> = new Map();
        const reloadPointerMap = get(ReloadChatPointer);
        // The loop keeps every reactive read; mounting is deferred to one holder after it, in the same order.
        const pendingMounts: Array<(run: MountHolderRun<number>) => void> = [];
        // Rows this run mounts at or beyond the fourth DOM position are skipped by the engine once they render, so the list is
        // held until they have rendered. Only rows that render a body can report; a comment row never does.
        let olderMounted = 0;
        const olderBodyRows: HTMLDivElement[] = [];

        for(let i=loadStart ; i >= loadEnd; i--){
            if(i < 0) break; // Prevent out of bounds
            const message = messages[i];
            const messageLargePortrait = message.role === 'user' ? (userIconPortrait ?? false) : ((currentCharacter as character).largePortrait ?? false);
            const reloadPointer = reloadPointerMap[i] ?? 0;
            const activeStreamingMessage = i === activeStreamingIndex && message.role === 'char';
            const hashMessageData = activeStreamingMessage ? '' : message.data;
            // Read here, where the effect already re-runs on the chat's `isStreaming`
            // writes, which happen in the same step as the registry changes. The
            // note is part of the hash, so removing the flag without touching the
            // text still re-mounts the message.
            const interruptedNote = message.interrupted === true && !isActiveStreamReply(message.chatId);
            // A reply still being received elsewhere shows its running note instead of "Interrupted"; the map is a rune
            // read, so the row re-mounts (through `rowTail`) when the reply ends.
            const replyRunning = interruptedNote && isNativeReplyRunning(message.chatId);
            const interrupted = interruptedNote && !replyRunning;
            // Only the registered reply at the last index defers its auto-translation. The same boolean is part of the
            // hash and a mount-time prop, so an instance that defers is replaced when the stream ends. `autoTranslate`
            // is read only for that row while it streams, so nothing else gains a dependency.
            const deferAutoTranslate = currentChat?.isStreaming === true
                && i === messages.length - 1
                && isActiveStreamReply(message.chatId)
                && DBState.db.autoTranslate === true;
            const rowId = message.chatId ?? '';
            const rowTail = i.toString() + messageLargePortrait.toString() + message.disabled?.toString() + reloadPointer.toString() + (interrupted ? 'interrupted' : '') + (replyRunning ? 'running' : '') + (deferAutoTranslate ? 'autotr' : '');
            const memoEntry = hashMemo.get(i);
            // The reply being streamed in 'off' mode: the last 'char' row of a streaming chat. Its row is carried in place
            // while only its text changes, and the translated view waits for the reply to end.
            const offTail = performanceMode === 'off'
                && currentChat?.isStreaming === true
                && i === messages.length - 1
                && message.role === 'char';
            const holdTail = offTail && isActiveStreamReply(message.chatId);
            // A row whose only change is a newly stamped id keeps its mounted instance and receives the id in place. It
            // holds for the same message object only: another object at this index (a switched chat or a shifted row)
            // replaces the row, and a carried tail is never kept here, so a stream still ends with one remount.
            const stampKept = memoEntry !== undefined
                && !memoEntry.streamCarry
                && memoEntry.msg === message
                && memoEntry.id === ''
                && rowId !== ''
                && memoEntry.data === hashMessageData
                && memoEntry.tail === rowTail;
            let currentHash: number;
            let streamCarry = false;
            if(stampKept){
                currentHash = memoEntry.hash;
            }
            else if(offTail && memoEntry && memoEntry.msg === message && memoEntry.id === rowId && memoEntry.tail === rowTail){
                currentHash = memoEntry.hash;
                streamCarry = true;
            }
            else if(memoEntry && !memoEntry.streamCarry && memoEntry.data === hashMessageData && memoEntry.id === rowId && memoEntry.tail === rowTail){
                currentHash = memoEntry.hash;
            }
            else{
                currentHash = hashCode(hashMessageData + rowId + rowTail);
            }
            nextHashMemo.set(i, { data: hashMessageData, id: rowId, tail: rowTail, hash: currentHash, streamCarry, msg: message });
            currentHashes.add(currentHash);
            if(!hashes.has(currentHash)){
                const b = document.createElement('div');
                b.setAttribute('x-hashed', currentHash.toString());
                b.classList.add('chat-message-container');
                if(loadStart - i >= 3){
                    olderMounted++;
                    if(!message.isComment){
                        olderBodyRows.push(b);
                    }
                }
                // The new row starts almost empty, so it keeps the replaced row's height until its body has rendered; otherwise
                // the list is short for that time and the reader's position is cut to the chat's end. Matched by index, not by id:
                // a script that writes the whole chat drops the id of the message it changed. Another chat's rows are not
                // replaced ones. A comment row never reports, and a streaming reply grows from nothing. Measured here, while
                // every old row is still in place and nothing was inserted.
                const streamingRow = currentChat?.isStreaming === true && i === messages.length - 1;
                const keepHeight = sameChat && memoEntry !== undefined && !message.isComment && !streamingRow
                    ? rowHeight(memoEntry.hash)
                    : 0;
                // A tail mounted at the end of a carried stream keeps the translated view the carried instance showed.
                // Read here, before the removal below unmounts that instance.
                const startTranslated = !offTail
                    && memoEntry?.streamCarry === true
                    && memoEntry.msg === message
                    && mountInstances.get(memoEntry.hash)?.isTranslatedView?.() === true;
                const props = {
                    message: message.data,
                    isLastMemory: false,
                    idx: i,
                    totalLength: messages.length,
                    img: message.role === 'user' ? userImage : charImage,
                    onReroll: onReroll,
                    unReroll: unReroll,
                    rerollIcon: 'dynamic' as const,
                    character: simpleChar,
                    largePortrait: messageLargePortrait,
                    messageGenerationInfo: message.generationInfo,
                    role: message.role,
                    name: message.role === 'user' ? currentUsername : currentCharacter.name,
                    isComment: message.isComment ?? false,
                    disabled: message.disabled ?? false,
                    isOptimizedStreamingMessage: activeStreamingMessage,
                    streamingOptimizationMode: performanceMode,
                    rawStreamingText: message.data,
                    interrupted,
                    replyRunning,
                    deferAutoTranslate,
                    translationHold: holdTail,
                    startTranslated,
                    expectedId: message.chatId,
                    onStep: onStep,
                    onBranch: onBranch,
                    getTreeView: getTreeView,
                    getBusy: getBusy,
                    surface: true,
                }
                const previousHash = nextHash;
                pendingMounts.push((run) => {
                    const inst = mount(ChatMessageBoundary, { target: b, props })
                    run.add(currentHash);
                    mountInstances.set(currentHash, inst);
                    if(keepHeight > 0){
                        const kept = keepRowHeight(b, keepHeight, () => { keptHeights.delete(kept); });
                        keptHeights.add(kept);
                    }
                    const nextElement = previousHash === 0 ? null : chatBody.querySelector(`[x-hashed="${previousHash}"]`);
                    if(nextElement){
                        chatBody.insertBefore(b, nextElement?.nextSibling);
                    }
                    else{
                        chatBody.prepend(b);
                    }
                })
            }
            else{
                mountInstances.get(currentHash)?.updateStreamingDisplay?.({
                    isOptimizedStreamingMessage: activeStreamingMessage,
                    streamingOptimizationMode: performanceMode,
                    rawStreamingText: message.data,
                    message: offTail ? message.data : undefined,
                    translationHold: holdTail,
                })
                if(stampKept){
                    mountInstances.get(currentHash)?.updateExpectedId?.(message.chatId)
                }
            }
            nextHash = currentHash;
            
        }

        //@ts-expect-error Set<T> requires type arg, and Set.difference needs 'esnext' lib (polyfilled by Core-js)
        const toRemove:Set = hashes.difference(currentHashes);
        releaseFocusIn(toRemove);

        if(pendingMounts.length > 0){
            // Taken before the first row is inserted, so no older row is laid out skipped at an unmeasured size.
            if(olderMounted > 0){
                const rowHold = holdUntilRowsRendered(chatBody, olderBodyRows, () => { rowHolds.delete(rowHold); });
                rowHolds.add(rowHold);
            }
            const run = mountHolders.begin();
            try{
                // Untracked: nothing the mounted components read may become a dependency of the Chats effect.
                run.attach($effect.root(() => untrack(() => {
                    for(const mountOne of pendingMounts){
                        mountOne(run);
                    }
                })));
            }
            finally{
                run.finish();
            }
        }

        toRemove.forEach((hash) => {
            const inst = mountInstances.get(hash);
            if(inst){
                unmount(inst);
                mountInstances.delete(hash);
            }
            mountHolders.release(hash);
            const element = chatBody.querySelector(`[x-hashed="${hash}"]`);
            if(element){
                forgetRows([element]);
                chatBody.removeChild(element);
            }
        });

        hashes = currentHashes;
        hashMemo = nextHashMemo;

    };

    // The warm hold of the list that is opening (see holdWarmAsks): taken before the new rows are mounted, so their loaders wait for it.
    // Plain variables on purpose: nothing renders from them, and the effect that writes them must not depend on them.
    let openWarmHold: (() => void) | null = null;
    let openWarmFrame: number | null = null;
    const requestFrame = (callback: () => void): number => typeof requestAnimationFrame === 'function' ? requestAnimationFrame(callback) : window.setTimeout(callback, 16);
    const cancelFrame = (id: number): void => { if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id); else window.clearTimeout(id); };
    function cancelOpenWarmFrame(): void {
        if(openWarmFrame !== null){
            cancelFrame(openWarmFrame);
            openWarmFrame = null;
        }
    }
    function takeOpenWarmHold(): void {
        // The pending hold keeps living through the loaders that wait on it; only its list signal is given here.
        openWarmHold?.();
        cancelOpenWarmFrame();
        openWarmHold = holdWarmAsks();
    }
    // Releases `which` and empties the slot only when `which` is still the pending hold, so a stale signal cannot end a newer one.
    function releaseOpenWarmHold(which: (() => void) | null): void {
        which?.();
        if(which !== null && openWarmHold === which){
            openWarmHold = null;
        }
    }
    // Gives the list signal of `forHold` after `frames` animation frames. A newer take cancels the pending frame, and its own
    // hold is released by its own call, so a stale frame cannot end a newer hold.
    function releaseAfterFrames(forHold: (() => void) | null, frames: number): void {
        openWarmFrame = requestFrame(() => {
            openWarmFrame = null;
            if(frames > 1){
                releaseAfterFrames(forHold, frames - 1);
            }
            else{
                releaseOpenWarmHold(forHold);
            }
        });
    }

    onDestroy(() => {
        console.log('Unmounting Chats');
        cancelOpenWarmFrame();
        releaseOpenWarmHold(openWarmHold);
        surfaceRowHold?.();
        surfaceRowHold = null;
        for(const rowHold of [...rowHolds]){
            rowHold.cancel();
        }
        for(const kept of [...keptHeights]){
            kept.cancel();
        }
        hashes.clear();
        hashMemo.clear();
        mountInstances.forEach((inst) => {
            unmount(inst);
        });
        mountInstances.clear();
        mountHolders.destroyAll();
    })

    // Drops every row so the next update mounts them all afresh from the current state.
    function unmountAllRows() {
        mountInstances.forEach((inst) => {
            unmount(inst);
        });
        mountInstances.clear();
        mountHolders.destroyAll();
        chatBody.querySelectorAll('[x-hashed]').forEach((element) => {
            forgetRows([element]);
            element.remove();
        });
        hashes = new Set();
        hashMemo = new Map();
    }

    function checkIfAtBottom() {
        if (!chatBody || !chatBody.parentElement) return true;
        const sc = chatBody.parentElement;
        const lastEl = chatBody.firstElementChild;
        if (!lastEl) return true;
        const rect = lastEl.getBoundingClientRect();
        const scRect = sc.getBoundingClientRect();
        return rect.top <= scRect.bottom + 100;
    }

    export const scrollToLatestMessage = () => {
        if(!chatBody) return;
        hasNewUnreadMessage = false;
        const element = chatBody.firstElementChild;
        if(element){
             element.scrollIntoView({ behavior: 'instant', block: 'start' });
        }
    }

    // Held for the whole bookmark jump or screenshot run by the caller, which releases it.
    export const holdRows = (): (() => void) => chatBody ? holdRowLayout(chatBody) : () => {};

    // A change of the list's width re-wraps every row, so rows are laid out for two frames after it. The first callback
    // only records the width; a height-only change takes no hold.
    $effect(() => {
        const list = chatBody;
        if(!list || typeof ResizeObserver !== 'function'){
            return;
        }
        let lastWidth: number | null = null;
        const observer = new ResizeObserver((entries) => {
            const entry = entries[entries.length - 1];
            if(!entry){
                return;
            }
            const width = entry.contentRect.width;
            const previous = lastWidth;
            lastWidth = width;
            if(previous === null || Math.abs(width - previous) < 1){
                return;
            }
            const release = holdRowLayout(list);
            const onFrames = () => {
                release();
                widthHolds.delete(onFrames);
            };
            widthHolds.add(onFrames);
            releaseRowHoldAfterFrames(onFrames, 2);
        });
        observer.observe(list);
        return () => {
            observer.disconnect();
            for(const release of [...widthHolds]){
                release();
            }
        };
    });

    let previousLength = 0;
    let previousChatRoomId: string | null = null;

    $effect(() => {
        console.log('Updating Chats');
        void $ReloadChatPointer; // Make $effect track ReloadChatPointer changes
        let rebuilding = false;
        let restoreTop: number | null = null;
        if(surfaceInstalled){
            // Streaming and every other update wait for the return; the release re-runs this effect once.
            if(chatSurface.hidden){
                return
            }
            rebuilding = chatSurface.rebuildEpoch !== lastRebuildEpoch;
            const capture = hideCapture;
            hideCapture = null;
            // A chat switched during the visit has no position to restore; the owner is read untracked so it adds no dependency.
            if(rebuilding && capture !== null && capture.owner === untrack(ownerKey)){
                restoreTop = capture.top;
            }
        }
        // The bottom position is read only when the auto-scroll block below will use it: a new 'char' reply in the same
        // chat. A streamed chunk grows no list, so it forces no layout here.
        const currentChatRoomId = getCurrentChatRoomId();
        const isSameChat = currentChatRoomId === previousChatRoomId;
        let newCharReply = false;
        if(isSameChat && messages.length > previousLength){
            const lastMsg = messages[messages.length - 1];
            newCharReply = !!lastMsg && lastMsg.role === 'char' && !!DBState.db.autoScrollToNewMessage;
        }
        const wasAtBottom = newCharReply ? checkIfAtBottom() : false;
        const scrollHost = chatBody?.parentElement ?? null;
        // Opening a list holds its warm images: a rebuild return (re-entry) and a room change (including the first run that
        // has a room). The take comes before any row is unmounted or mounted, so every new row's loader waits for it. A rebuild
        // gives its list signal one frame after the scroll restore, a room change two frames after the rows mount. A stream
        // chunk or an append in the same room takes nothing.
        let signalFrames = 0;
        if(rebuilding){
            takeOpenWarmHold();
            signalFrames = 1;
        }
        else if(!isSameChat && currentChatRoomId !== null){
            takeOpenWarmHold();
            signalFrames = 2;
        }
        const signalHold = signalFrames > 0 ? openWarmHold : null;
        if(rebuilding){
            lastRebuildEpoch = chatSurface.rebuildEpoch;
            unmountAllRows();
        }
        updateChatBody(isSameChat && currentChatRoomId !== null)
        if(restoreTop !== null && scrollHost){
            scrollHost.scrollTop = restoreTop;
        }
        if(surfaceRowHold !== null){
            releaseRowHoldAfterFrames(surfaceRowHold, 2);
            surfaceRowHold = null;
        }
        if(signalHold !== null){
            releaseAfterFrames(signalHold, signalFrames);
        }

        // Scroll-to-bottom after a window reset that actually lowered
        // loadPages (Stage A, A-lite). Reading windowResetToken here makes it
        // a dependency of this effect, which is fine: it changes in the same
        // flush as loadPages, so this effect already reruns for that reset.
        // Deliberately not scrollToLatestMessage: its scrollIntoView hides a
        // tall newest message and the composer, and drifts once the async
        // ChatBody parse settles.
        if(windowResetToken !== lastHandledResetToken){
            lastHandledResetToken = windowResetToken;
            if(chatBody?.parentElement){
                chatBody.parentElement.scrollTop = 0;
            }
        }

        // Only auto-scroll if it's the same chat and new messages were added
        if(newCharReply){
            if(wasAtBottom || DBState.db.alwaysScrollToNewMessage){
                const element = chatBody.firstElementChild;
                if(element){
                    setTimeout(() => {
                        element.scrollIntoView({ behavior: 'instant', block: 'start' });
                    }, 700);
                }
            } else {
                hasNewUnreadMessage = true;
            }
        }
        previousLength = messages.length;
        previousChatRoomId = currentChatRoomId;
    })

</script>

<div class="flex flex-col-reverse outline-none" data-part="chat-messages" role="region" aria-label={language.chatShellMessages} tabindex="-1" bind:this={chatBody}></div>
