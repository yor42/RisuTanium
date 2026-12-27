/**
 * Whether a Hybrid or Utility conversation is on screen. The module that holds the open conversation is never imported
 * statically here: a caller names the open conversation, and the watch loads that module only while a surface that shows it
 * is up.
 */
import { fromStore } from 'svelte/store'
import { sideChatLayer } from '../../../lib/SideChat/sideChatLayerState.svelte'
import { utilityOpen, utilityScreenMounts } from '../../../lib/Utility/utilityGate'
import { quickChatCompact } from '../../quickChat/compactController.svelte'
import { pageStorageModeStore } from '../../storage/pageStorageMode'
import { PlaygroundStore, selectedCharID } from '../../stores.svelte'
import { chatViewShowing, isPageVisible } from '../chatOnScreen.svelte'

function readStores() {
    return {
        selected: fromStore(selectedCharID),
        playground: fromStore(PlaygroundStore),
        opened: fromStore(utilityOpen),
        pageMode: fromStore(pageStorageModeStore),
    }
}

// Made at the first read, so loading this module touches no store of an import cycle that is still loading.
let stores: ReturnType<typeof readStores> | null = null

/**
 * Whether the open conversation can be seen: the page is visible, and the Quick Chat compact layer, the side-chat layer or
 * the uncovered Utility screen is shown. Reactive.
 */
export function openConversationShowing(): boolean {
    if (!isPageVisible()) {
        return false
    }
    if (quickChatCompact.view.shown || sideChatLayer.shown) {
        return true
    }
    stores ??= readStores()
    return chatViewShowing() && utilityScreenMounts({
        selectedCharID: stores.selected.current,
        playground: stores.playground.current,
        utilityOpen: stores.opened.current,
        pageMode: stores.pageMode.current,
    })
}

type Engine = typeof import('./utilityConversation.svelte')

/**
 * Calls `onShown` with the open conversation each time it comes on screen: the page is shown again, a surface opens or
 * another conversation is opened. The returned function stops it.
 */
export function watchShownConversation(onShown: (conversationId: string) => void): () => void {
    let engine = $state.raw<Engine | null>(null)
    return $effect.root(() => {
        $effect(() => {
            if (!openConversationShowing()) {
                return
            }
            if (engine === null) {
                import('./utilityConversation.svelte').then(
                    (loaded) => { engine = loaded },
                    (error: unknown) => { console.error(error) },
                )
                return
            }
            onShown(engine.utilityConversation.conversationId)
        })
    })
}
