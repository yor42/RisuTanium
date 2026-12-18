/**
 * The composer text of the open Utility conversation. It lives outside the screens so the full Hybrid composer and
 * the Quick Chat compact composer edit one draft, and leaving or reopening either keeps it for the session.
 */
export const utilityDraft: { text: string } = $state({ text: '' })
