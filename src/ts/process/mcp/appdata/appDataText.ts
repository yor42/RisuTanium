/**
 * The one reader of raw character, module and preset field text. `partText` composes a part as fixed-order `label: value` lines and
 * redacts the whole composition, so every snippet, preview, range and search runs over text that holds no known key.
 * Search folds case per code point and maps each match back to a code point offset of the original text.
 */
import { regexReadName } from '../../../iris/irisReadNames'
import type { AdmittedSource, AppDataPart } from './appDataAdmit'

/** The parts that are one text; every other part is a list of entries. */
export function isTextPart(part: AppDataPart): boolean {
    return part === 'info' || part === 'creator_notes' || part === 'background'
}

function shown(value: unknown): string {
    if (typeof value === 'string') {
        return value
    }
    if (value === undefined || value === null) {
        return ''
    }
    if (Array.isArray(value)) {
        return value.map(shown).join(', ')
    }
    if (typeof value === 'object') {
        return JSON.stringify(value) ?? ''
    }
    return String(value)
}

function lines(pairs: readonly (readonly [string, unknown])[]): string {
    return pairs.map(([label, value]) => `${label}: ${shown(value)}`).join('\n')
}

function recordOf(value: unknown): Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function listOf(value: unknown): unknown[] {
    return Array.isArray(value) ? value : []
}

/** The number of entries of a list part, or null for a text part. */
export function entryCount(source: AdmittedSource, part: AppDataPart): number | null {
    switch (source.kind) {
        case 'character': {
            const owner = source.character
            switch (part) {
                case 'greetings': return listOf(owner.alternateGreetings).length
                case 'lorebook': return listOf(owner.globalLore).length
                case 'regex': return listOf(owner.customscript).length
                case 'scripts': return listOf(owner.triggerscript).length
                case 'chat': return listOf(source.chat?.message).length
                default: return null
            }
        }
        case 'module':
            switch (part) {
                case 'lorebook': return listOf(source.module.lorebook).length
                case 'regex': return listOf(source.module.regex).length
                case 'scripts': return listOf(source.module.trigger).length
                default: return null
            }
        case 'preset':
            switch (part) {
                case 'prompt_template': return listOf(source.preset.promptTemplate).length
                case 'regex': return listOf(source.preset.regex).length
                default: return null
            }
        case 'persona':
            return null
    }
}

function loreText(value: unknown): string {
    const lore = recordOf(value)
    return lines([
        ['comment', lore.comment], ['key', lore.key], ['secondkey', lore.secondkey],
        ['mode', lore.mode], ['alwaysActive', lore.alwaysActive], ['content', lore.content],
    ])
}

function regexText(value: unknown): string {
    const script = recordOf(value)
    return lines([
        ['comment', script.comment], ['type', script.type], ['in', script.in], ['out', script.out], ['flag', script.flag],
    ])
}

/**
 * A character's regex row. A row with no comment is addressed by the name the propose tool checks (`regexReadName`), so
 * that name leads the text; a named row is already addressed by its comment. Module and preset rows use `regexText`.
 */
function characterRegexText(value: unknown): string {
    const script = recordOf(value)
    const named = typeof script.comment === 'string' && script.comment !== ''
    const name = named ? null : regexReadName(value)
    return name === null ? regexText(value) : `name: ${name}\n${regexText(value)}`
}

function triggerText(value: unknown): string {
    const row = recordOf(value)
    return lines([
        ['comment', row.comment], ['type', row.type], ['conditions', row.conditions], ['effect', row.effect],
    ])
}

function promptText(value: unknown): string {
    const item = recordOf(value)
    return lines([
        ['type', item.type], ['type2', item.type2], ['role', item.role], ['role2', item.role2], ['name', item.name], ['text', item.text],
        ['innerFormat', item.innerFormat], ['defaultText', item.defaultText], ['rangeStart', item.rangeStart], ['rangeEnd', item.rangeEnd], ['depth', item.depth],
    ])
}

function entryText(source: AdmittedSource, part: AppDataPart, index: number): string {
    switch (source.kind) {
        case 'character': {
            const owner = source.character
            switch (part) {
                case 'greetings': return shown(listOf(owner.alternateGreetings)[index])
                case 'lorebook': return loreText(listOf(owner.globalLore)[index])
                case 'regex': return characterRegexText(listOf(owner.customscript)[index])
                case 'scripts': return triggerText(listOf(owner.triggerscript)[index])
                case 'chat': return shown(recordOf(listOf(source.chat?.message)[index]).data)
                default: return ''
            }
        }
        case 'module':
            switch (part) {
                case 'lorebook': return loreText(listOf(source.module.lorebook)[index])
                case 'regex': return regexText(listOf(source.module.regex)[index])
                case 'scripts': return triggerText(listOf(source.module.trigger)[index])
                default: return ''
            }
        case 'preset':
            switch (part) {
                case 'prompt_template': return promptText(listOf(source.preset.promptTemplate)[index])
                case 'regex': return regexText(listOf(source.preset.regex)[index])
                default: return ''
            }
        case 'persona':
            return ''
    }
}

/** The fixed-order lines of a text part; a part the kind does not have is ''. */
function textLines(source: AdmittedSource, part: AppDataPart): string {
    switch (source.kind) {
        case 'character': {
            const owner = source.character
            switch (part) {
                case 'info':
                    return lines([
                        ['name', owner.name], ['chaId', owner.chaId], ['desc', owner.desc], ['personality', owner.personality],
                        ['scenario', owner.scenario], ['firstMessage', owner.firstMessage], ['exampleMessage', owner.exampleMessage],
                        ['systemPrompt', owner.systemPrompt], ['postHistoryInstructions', owner.postHistoryInstructions],
                        ['replaceGlobalNote', owner.replaceGlobalNote], ['tags', owner.tags], ['creator', owner.creator],
                        ['characterVersion', owner.characterVersion],
                    ])
                case 'creator_notes':
                    return shown(owner.creatorNotes)
                case 'background':
                    return lines([['backgroundHTML', owner.backgroundHTML], ['backgroundCSS', owner.backgroundCSS]])
                default:
                    return ''
            }
        }
        case 'module':
            switch (part) {
                case 'info':
                    return lines([['name', source.module.name], ['id', source.module.id], ['namespace', source.module.namespace], ['description', source.module.description]])
                case 'background':
                    return lines([['backgroundEmbedding', source.module.backgroundEmbedding]])
                default:
                    return ''
            }
        case 'preset':
            if (part !== 'info') {
                return ''
            }
            return lines([
                ['name', source.preset.name], ['id', source.preset.id], ['temperature', source.preset.temperature], ['maxContext', source.preset.maxContext],
                ['maxResponse', source.preset.maxResponse], ['frequencyPenalty', source.preset.frequencyPenalty], ['PresensePenalty', source.preset.PresensePenalty],
                ['top_p', source.preset.top_p], ['top_k', source.preset.top_k], ['repetition_penalty', source.preset.repetition_penalty],
                ['min_p', source.preset.min_p], ['top_a', source.preset.top_a], ['mainPrompt', source.preset.mainPrompt],
                ['jailbreak', source.preset.jailbreak], ['globalNote', source.preset.globalNote],
            ])
        case 'persona':
            if (part !== 'info') {
                return ''
            }
            return lines([['name', source.persona.name], ['id', source.persona.id], ['description', source.persona.description], ['note', source.persona.note]])
    }
}

function wholeText(source: AdmittedSource, part: AppDataPart): string {
    if (isTextPart(part)) {
        return textLines(source, part)
    }
    const count = entryCount(source, part) ?? 0
    const entries: string[] = []
    for (let at = 0; at < count; at++) {
        entries.push(entryText(source, part, at))
    }
    return entries.join(part === 'chat' ? '\n' : '\n\n')
}

/**
 * The redacted text of a part, or of entry `index` of a list part. This is the only function that reads raw field
 * text; an index outside the list gives ''.
 */
export function partText(source: AdmittedSource, part: AppDataPart, index?: number): string {
    const raw = index === undefined || isTextPart(part) ? wholeText(source, part) : entryText(source, part, index)
    return source.redact(raw)
}

function foldPoint(point: string): string {
    return point.toLowerCase()
}

/**
 * The code point offsets in `text` where `query` matches case-insensitively, without overlap. Both sides are folded
 * per code point, and a match is reported at the original code point its folded text starts in, so a code point whose
 * fold is longer (U+0130) does not shift the offsets that follow.
 */
export function searchOffsets(text: string, query: string, limit = Infinity): number[] {
    const needle = Array.from(query).map(foldPoint).join('')
    if (needle === '') {
        return []
    }
    let folded = ''
    const originOf: number[] = []
    let at = 0
    for (const point of text) {
        const lower = foldPoint(point)
        for (let unit = 0; unit < lower.length; unit++) {
            originOf.push(at)
        }
        folded += lower
        at++
    }
    const found: number[] = []
    let from = 0
    while (found.length < limit) {
        const hit = folded.indexOf(needle, from)
        if (hit === -1) {
            break
        }
        found.push(originOf[hit])
        from = hit + needle.length
    }
    return found
}
