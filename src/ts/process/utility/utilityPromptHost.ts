import type { UtilityPrompts } from './utilityConversation.svelte'
import { drainParkedQuestions } from './utilityParkedQuestions.svelte'

// Engine-free on purpose: Home and the screen hold the Utility questions through this module, and Home must not load
// the conversation engine just to be able to ask them. Newest entry answers; a release removes only its own entry.
const held: { prompts: UtilityPrompts }[] = []

/** Holds `prompts` as the questions the engine asks. Returns an idempotent release that removes only this hold. */
export function holdUtilityPrompts(prompts: UtilityPrompts): () => void {
    const entry = { prompts }
    held.push(entry)
    // Questions parked while nothing held go to the newest holder, which is this one.
    drainParkedQuestions(heldUtilityPrompts)
    return () => {
        const index = held.indexOf(entry)
        if (index !== -1) {
            held.splice(index, 1)
        }
    }
}

/** The questions of the newest hold still held, or null when nothing holds. */
export function heldUtilityPrompts(): UtilityPrompts | null {
    return held.length === 0 ? null : held[held.length - 1].prompts
}
