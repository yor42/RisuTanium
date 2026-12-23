import { BUILTIN_IRIS_VOICE } from './builtinIrisVoice'

/**
 * The built-in Iris assistant: an ordinary v1 record and an ordinary task preset whose ids are fixed. The ids are persisted
 * identity (conversations, the default and the grants bind to them) and never change; the id is the only authority, there
 * is no marker key. A leaf: its only runtime import is the shipped Iris voice text.
 */
export const BUILTIN_IRIS_ID = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'
export const BUILTIN_IRIS_PRESET_ID = '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d'
export const BUILTIN_IRIS_NAME = 'Iris'

/** The shipped Iris voice text, whatever the "voice" setting says: the built-in's persona fallback and what Reset restores. */
export const BUILTIN_IRIS_PERSONA = BUILTIN_IRIS_VOICE

export function isBuiltinIris(id: string | null | undefined): boolean {
    return id === BUILTIN_IRIS_ID
}
