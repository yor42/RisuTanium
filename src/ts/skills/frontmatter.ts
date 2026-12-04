import { parseDocument } from 'yaml'

/**
 * Splits a SKILL.md text into its frontmatter fields and its body. Pure and synchronous: it reads no file and has
 * no side effect, so the bundled registry can run it at module load.
 */

export const SKILL_NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const SKILL_NAME_MAX = 40
export const SKILL_DESCRIPTION_MAX = 500
export const SKILL_VERSION_MAX = 40
/** The longest frontmatter block, in UTF-8 bytes, that is parsed. */
export const FRONTMATTER_MAX_BYTES = 64 * 1024
/** The most alias references the YAML header may resolve; a header that needs more is refused as invalid. */
const YAML_MAX_ALIAS_COUNT = 100

export type FrontmatterRefusal =
    | 'no-frontmatter'
    | 'no-closing-fence'
    | 'frontmatter-too-large'
    | 'frontmatter-invalid'
    | 'frontmatter-not-map'
    | 'frontmatter-field-type'
    | 'bad-name'
    | 'bad-description'

export type SkillFrontmatterResult =
    | { ok: true, name: string, description: string, version?: string, body: string }
    | { ok: false, reason: FrontmatterRefusal }

const FENCE = '---'

/** The text with one leading byte order mark removed and every CRLF turned into LF. */
export function normalizeSkillText(text: string): string {
    const bare = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
    return bare.replace(/\r\n/g, '\n')
}

function refuse(reason: FrontmatterRefusal): SkillFrontmatterResult {
    return { ok: false, reason }
}

/** The first line after the opening fence that is exactly the fence: where the block ends and the body starts. */
function findClosingFence(text: string): { blockEnd: number, bodyStart: number } | null {
    let lineStart = FENCE.length + 1
    while (lineStart <= text.length) {
        const newline = text.indexOf('\n', lineStart)
        const lineEnd = newline === -1 ? text.length : newline
        if (text.slice(lineStart, lineEnd) === FENCE) {
            return { blockEnd: lineStart, bodyStart: newline === -1 ? text.length : newline + 1 }
        }
        if (newline === -1) {
            return null
        }
        lineStart = newline + 1
    }
    return null
}

function parseHeader(block: string): Record<string, unknown> | FrontmatterRefusal {
    const document = parseDocument(block, { schema: 'core', uniqueKeys: true })
    if (document.errors.length > 0) {
        return 'frontmatter-invalid'
    }
    let data: unknown
    try {
        data = document.toJS({ maxAliasCount: YAML_MAX_ALIAS_COUNT })
    } catch {
        return 'frontmatter-invalid'
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        return 'frontmatter-not-map'
    }
    return data as Record<string, unknown>
}

export function splitSkillText(rawText: string): SkillFrontmatterResult {
    const text = normalizeSkillText(rawText)
    if (!text.startsWith(`${FENCE}\n`)) {
        return refuse('no-frontmatter')
    }
    const fence = findClosingFence(text)
    if (!fence) {
        return refuse('no-closing-fence')
    }
    const block = text.slice(FENCE.length + 1, fence.blockEnd)
    if (new TextEncoder().encode(block).length > FRONTMATTER_MAX_BYTES) {
        return refuse('frontmatter-too-large')
    }
    const header = parseHeader(block)
    if (typeof header === 'string') {
        return refuse(header)
    }
    const { name, description, version } = header
    if (typeof name !== 'string' || typeof description !== 'string') {
        return refuse('frontmatter-field-type')
    }
    if (!SKILL_NAME_PATTERN.test(name) || name.length > SKILL_NAME_MAX) {
        return refuse('bad-name')
    }
    const trimmed = description.trim()
    if (trimmed.length === 0 || trimmed.length > SKILL_DESCRIPTION_MAX || /[\u0000-\u001f]/.test(trimmed)) {
        return refuse('bad-description')
    }
    const result: SkillFrontmatterResult = { ok: true, name, description: trimmed, body: text.slice(fence.bodyStart) }
    if (typeof version === 'string' && version.length <= SKILL_VERSION_MAX) {
        result.version = version
    }
    return result
}

/** The SKILL.md text of a bundled skill: single-quoted frontmatter, then the body, joined with LF. */
export function composeSkillFile(name: string, description: string, body: string): string {
    return `${FENCE}\nname: ${name}\ndescription: '${description.replace(/'/g, "''")}'\n${FENCE}\n${body}`
}
