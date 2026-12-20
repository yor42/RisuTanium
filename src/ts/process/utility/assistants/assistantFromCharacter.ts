import { isAssistantImageKey, isAssistantStateName } from './assistantModel'

/**
 * Maps a character to the data an assistant snapshot is made from. Pure and synchronous: it reads a fixed set of named fields,
 * never mutates the input, and copies text verbatim, so a macro, CBS tag or script stays literal text and nothing is evaluated.
 * No other character field is read.
 */

/** The only character fields the mapping reads; a live character and an import's returned character both fit. */
export interface CharacterSource {
    name?: unknown
    image?: unknown
    desc?: unknown
    personality?: unknown
    scenario?: unknown
    systemPrompt?: unknown
    creatorNotes?: unknown
    emotionImages?: unknown
    additionalAssets?: unknown
}

export type PersonaPartName = 'description' | 'personality' | 'scenario' | 'systemPrompt' | 'creatorNotes'

export interface PersonaPart {
    part: PersonaPartName
    text: string
    on: boolean
}

export type CandidateSkip = 'bad-key' | 'not-image'

export interface ImageCandidate {
    origin: 'portrait' | 'emotion' | 'asset'
    /** Position in the source list (0 for the portrait). */
    index: number
    /** The source asset key. */
    key: string
    /** The proposed state name; '' for the portrait. */
    name: string
    status: { ok: true } | { ok: false, reason: CandidateSkip }
}

export interface CharacterMapping {
    name: string
    persona: PersonaPart[]
    portrait: ImageCandidate | null
    states: ImageCandidate[]
}

const STATE_NAME_MAX_UNITS = 64
const IMAGE_ASSET_EXTS: ReadonlySet<string> = new Set(['png', 'apng', 'jpg', 'jpeg', 'gif', 'webp'])
const PERSONA_ORDER: readonly PersonaPartName[] = ['description', 'personality', 'scenario', 'systemPrompt', 'creatorNotes']

function textOf(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

/** At most `max` UTF-16 units of `text`, never ending between the two halves of a surrogate pair. */
function cutUnits(text: string, max: number): string {
    if (text.length <= max) {
        return text
    }
    let end = max
    const last = text.charCodeAt(end - 1)
    if (last >= 0xd800 && last <= 0xdbff) {
        end -= 1
    }
    return text.slice(0, end)
}

/** A valid state name made from `raw`, or null when nothing valid is left. */
export function normalizeStateName(raw: unknown): string | null {
    if (typeof raw !== 'string') {
        return null
    }
    const cleaned = cutUnits(raw.replace(/[\u0000-\u001f\u007f]/g, '').trim(), STATE_NAME_MAX_UNITS).trim()
    return isAssistantStateName(cleaned) ? cleaned : null
}

/** The enabled, non-blank parts in their fixed order, joined by a blank line; text is taken verbatim. */
export function composePersona(parts: readonly PersonaPart[]): string {
    const texts: string[] = []
    for (const name of PERSONA_ORDER) {
        const found = parts.find((part) => part.part === name)
        if (found !== undefined && found.on && found.text.trim() !== '') {
            texts.push(found.text)
        }
    }
    return texts.join('\n\n')
}

/** `base`, or `base` with a ` 2`, ` 3`... suffix, whichever is valid and not yet used; the result is recorded as used. */
function uniqueName(base: string, used: Set<string>): string {
    let candidate = base
    for (let n = 2; used.has(candidate) || !isAssistantStateName(candidate); n++) {
        const suffix = ` ${n}`
        candidate = cutUnits(base, STATE_NAME_MAX_UNITS - suffix.length).trimEnd() + suffix
    }
    used.add(candidate)
    return candidate
}

export function mapCharacterToAssistant(source: CharacterSource): CharacterMapping {
    const persona: PersonaPart[] = [
        { part: 'description', text: textOf(source.desc), on: true },
        { part: 'personality', text: textOf(source.personality), on: true },
        { part: 'scenario', text: textOf(source.scenario), on: false },
        { part: 'systemPrompt', text: textOf(source.systemPrompt), on: false },
        { part: 'creatorNotes', text: textOf(source.creatorNotes), on: false },
    ]

    let portrait: ImageCandidate | null = null
    if (typeof source.image === 'string' && source.image !== '') {
        portrait = {
            origin: 'portrait',
            index: 0,
            key: source.image,
            name: '',
            status: isAssistantImageKey(source.image) ? { ok: true } : { ok: false, reason: 'bad-key' },
        }
    }

    const states: ImageCandidate[] = []
    const used = new Set<string>()

    if (Array.isArray(source.emotionImages)) {
        const entries: unknown[] = source.emotionImages
        entries.forEach((entry, index) => {
            if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1] !== 'string') {
                return
            }
            const key: string = entry[1]
            states.push({
                origin: 'emotion',
                index,
                key,
                name: uniqueName(normalizeStateName(entry[0]) ?? `emotion-${index + 1}`, used),
                status: isAssistantImageKey(key) ? { ok: true } : { ok: false, reason: 'bad-key' },
            })
        })
    }

    if (Array.isArray(source.additionalAssets)) {
        const entries: unknown[] = source.additionalAssets
        entries.forEach((entry, index) => {
            if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1] !== 'string') {
                return
            }
            const key: string = entry[1]
            const ext = typeof entry[2] === 'string' ? entry[2].toLowerCase() : ''
            let status: ImageCandidate['status'] = { ok: true }
            if (!isAssistantImageKey(key)) {
                status = { ok: false, reason: 'bad-key' }
            }
            else if (!IMAGE_ASSET_EXTS.has(ext)) {
                status = { ok: false, reason: 'not-image' }
            }
            states.push({
                origin: 'asset',
                index,
                key,
                name: uniqueName(normalizeStateName(entry[0]) ?? `asset-${index + 1}`, used),
                status,
            })
        })
    }

    return { name: textOf(source.name).trim(), persona, portrait, states }
}
