/**
 * The speaking styles of an assistant's voice: the fixed English instruction of each preset, and what one binding asks a
 * speech server for. Only the binding's own members are read. Pure, with no runtime import.
 */
import type { VoiceBinding } from './voiceTypes'

export const VOICE_STYLE_PRESETS = {
    calm: 'Speak in a calm, relaxed and unhurried tone.',
    warm: 'Speak in a warm, friendly and gentle tone.',
    lively: 'Speak in a lively, upbeat and energetic tone.',
    serious: 'Speak in a serious, measured and matter-of-fact tone.',
} as const

export type VoiceStylePreset = keyof typeof VOICE_STYLE_PRESETS
/** A preset, or the user's own instruction. */
export type VoiceStyle = VoiceStylePreset | 'custom'

function isPreset(value: string): value is VoiceStylePreset {
    return Object.prototype.hasOwnProperty.call(VOICE_STYLE_PRESETS, value)
}

/** The style a stored member names; absent or unknown reads as none. */
export function styleChoiceOf(value: unknown): VoiceStyle | null {
    if (typeof value !== 'string') return null
    return value === 'custom' || isPreset(value) ? value : null
}

/** The instruction to send with each sentence, or null for no style: no choice, or a custom style with blank text. */
export function styleInstructions(binding: Pick<VoiceBinding, 'style' | 'styleText'>): string | null {
    const style = styleChoiceOf(binding.style)
    if (style === null) return null
    if (style !== 'custom') return VOICE_STYLE_PRESETS[style]
    const text = typeof binding.styleText === 'string' ? binding.styleText.trim() : ''
    return text === '' ? null : text
}
