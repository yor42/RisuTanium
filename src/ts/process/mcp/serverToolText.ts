import type { RPCToolCallContent } from './mcplib'

/**
 * What a workspace server may put in front of the model. A server is third-party: its tool names, descriptions and
 * schemas are filtered here before they are offered, and its call results are capped before the model reads them.
 * Pure; imports only a type.
 */
export const SERVER_TOOL_LIMITS = {
    /** Tools accepted from one server, unless the user set another number (`mcpLimits`). */
    perServer: 64,
    /** Tools accepted from all servers of one run, unless the user set another number. */
    perRun: 128,
    descriptionPoints: 1024,
    schemaBytes: 16 * 1024,
    resultBytes: 64 * 1024,
} as const

const NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const HIDDEN_DESCRIPTION_CHARS = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g
const truncationNote = (maxBytes: number) => `\n[Result cut: it was longer than ${maxBytes / 1024} KiB.]`

export interface OfferedServerTool {
    name: string
    description: string
    inputSchema: Record<string, unknown>
}

export interface AdmittedTools {
    tools: OfferedServerTool[]
    /** Tools dropped for an invalid or colliding name, a non-object or oversized schema. */
    skipped: number
    /** Valid tools left out because the server already had its most. */
    overServerCap: number
    /** Valid tools left out because the run already had its most. */
    overRunCap: number
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

function utf8Length(text: string): number {
    return new TextEncoder().encode(text).length
}

function schemaWithinLimit(schema: Record<string, unknown>): boolean {
    try {
        const text = JSON.stringify(schema)
        return typeof text === 'string' && utf8Length(text) <= SERVER_TOOL_LIMITS.schemaBytes
    } catch {
        return false
    }
}

/** The description with control and bidi characters removed, cut to 1024 code points; anything but a string is empty. */
export function cleanToolDescription(description: unknown): string {
    if (typeof description !== 'string') {
        return ''
    }
    return Array.from(description.replace(HIDDEN_DESCRIPTION_CHARS, '')).slice(0, SERVER_TOOL_LIMITS.descriptionPoints).join('')
}

/**
 * Filters one server's listed tools in listing order. `taken` holds the names already offered (workspace tools and earlier
 * servers) and gains every accepted name; `runRemaining` is how many more tools the run may take. A tool that fails a
 * check counts as skipped; a valid tool past a cap counts as over that cap. `annotations` are never copied.
 */
export function admitTools(listed: readonly unknown[], taken: Set<string>, runRemaining: number, perServer: number = SERVER_TOOL_LIMITS.perServer): AdmittedTools {
    const result: AdmittedTools = { tools: [], skipped: 0, overServerCap: 0, overRunCap: 0 }
    for (const item of listed) {
        const tool = isPlainObject(item) ? item : null
        const name = tool !== null && typeof tool.name === 'string' ? tool.name : null
        const schema = tool !== null ? tool.inputSchema : undefined
        if (name === null || !NAME_PATTERN.test(name) || taken.has(name) || !isPlainObject(schema) || !schemaWithinLimit(schema)) {
            result.skipped++
            continue
        }
        if (result.tools.length >= perServer) {
            result.overServerCap++
            continue
        }
        if (result.tools.length >= runRemaining) {
            result.overRunCap++
            continue
        }
        taken.add(name)
        result.tools.push({ name, description: cleanToolDescription(tool?.description), inputSchema: schema })
    }
    return result
}

function clipUtf8(text: string, maxBytes: number): string {
    const bytes = new TextEncoder().encode(text)
    let end = Math.min(maxBytes, bytes.length)
    // Never cut inside a code point: step back over its continuation bytes.
    while (end > 0 && end < bytes.length && (bytes[end] & 0xC0) === 0x80) {
        end--
    }
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes.subarray(0, end))
}

/**
 * One text part from a server's call result: the text parts joined by a newline, a note counting the parts that are not
 * text, all capped at `maxBytes` of UTF-8 (64 KiB unless the caller names the user's own number) with a closing note when cut.
 */
export function capResult(content: readonly RPCToolCallContent[], maxBytes: number = SERVER_TOOL_LIMITS.resultBytes): RPCToolCallContent[] {
    const texts: string[] = []
    let other = 0
    for (const part of content) {
        if (part.type === 'text' && typeof part.text === 'string') {
            texts.push(part.text)
        } else {
            other++
        }
    }
    let text = texts.join('\n')
    if (other > 0) {
        const note = other === 1 ? '[1 non-text part was left out.]' : `[${other} non-text parts were left out.]`
        text = text === '' ? note : `${text}\n${note}`
    }
    if (utf8Length(text) > maxBytes) {
        const note = truncationNote(maxBytes)
        text = clipUtf8(text, maxBytes - utf8Length(note)) + note
    }
    return [{ type: 'text', text }]
}
