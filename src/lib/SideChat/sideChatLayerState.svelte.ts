/**
 * The shown state of the side-chat layer, in memory only. This leaf is imported by the app shell, the chat button and Home,
 * so it carries no engine code: the layer itself and the entries load lazily. `theme` is the layer's view (the chat or the
 * novel view); it is never saved and starts as the chat.
 */
export const sideChatLayer: { shown: boolean, theme: 'chat' | 'novel' } = $state({ shown: false, theme: 'chat' })

export function showSideChatLayer(): void {
    sideChatLayer.shown = true
}

export function hideSideChatLayer(): void {
    sideChatLayer.shown = false
}
