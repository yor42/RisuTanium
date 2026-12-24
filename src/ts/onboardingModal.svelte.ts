import type { Chat } from './storage/database.svelte'

/** Whether the onboarding layer is open. The target below is read once, when the layer mounts. */
export const onboardingModalStore = $state({ open: false })

interface OnboardingModalTarget {
    chaId: string
    chat: Chat
}

// The tapped character and chat object, held outside the reactive state so the chat keeps the identity of the live
// database proxy the caller passed. The layer binds to these, not to whatever is selected when it finishes loading.
let target: OnboardingModalTarget | null = null

/** Opens the layer for the chat the user tapped; `chat` must be the live database chat. */
export function openOnboardingModal(chaId: string, chat: Chat) {
    target = { chaId, chat }
    onboardingModalStore.open = true
}

export function closeOnboardingModal() {
    onboardingModalStore.open = false
    target = null
}

export function onboardingModalTarget(): OnboardingModalTarget | null {
    return target
}
