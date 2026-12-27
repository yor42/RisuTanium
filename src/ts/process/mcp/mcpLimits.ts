/**
 * How much the MCP servers may offer and how long they may take to start: the user's own values, kept only in one
 * device-local byte-store key. Never in the database, a `.bin` or a `.rtb`, so a restore, an import, a card or a module
 * cannot change them.
 */

/** The byte store is loaded on first use, so importing this module runs no platform detection. */
async function getAppStore() {
    const { getAppStore: select } = await import('../../storage/store/appStore')
    return await select()
}

export const MCP_LIMITS_KEY = 'consent/mcp-limits.json'

const FORMAT_VERSION = 1

export const MCP_LIMIT_KEYS = ['toolsPerServer', 'toolsPerReply', 'resultKiB', 'startSeconds'] as const
export type McpLimitKey = typeof MCP_LIMIT_KEYS[number]
export type McpLimits = Record<McpLimitKey, number>

export const MCP_LIMIT_DEFAULTS: Readonly<McpLimits> = { toolsPerServer: 64, toolsPerReply: 128, resultKiB: 64, startSeconds: 20 }
export const MCP_LIMIT_MIN: Readonly<McpLimits> = { toolsPerServer: 1, toolsPerReply: 1, resultKiB: 1, startSeconds: 10 }
export const MCP_LIMIT_MAX: Readonly<McpLimits> = { toolsPerServer: 1000, toolsPerReply: 1000, resultKiB: 1024, startSeconds: 600 }

/** What a program gets until it has started once since the app opened: the first start of an npx, uvx or docker server downloads it. */
export const FIRST_START_SECONDS = 120

/**
 * Set once the stored file could not be read. The stored bytes are then kept as they are and never written for the rest of
 * the page; a change holds in memory only.
 */
let unwritableMemory: McpLimits | null = null
let writeChain: Promise<void> = Promise.resolve()

function inRange(key: McpLimitKey, value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= MCP_LIMIT_MIN[key] && value <= MCP_LIMIT_MAX[key]
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The values of a stored file, or null for a file this build cannot read. A value outside its range reads as its default. */
function decode(bytes: Uint8Array): McpLimits | null {
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return null
    }
    if (!isPlainRecord(data) || data.v !== FORMAT_VERSION) {
        return null
    }
    const limits: McpLimits = { ...MCP_LIMIT_DEFAULTS }
    for (const key of MCP_LIMIT_KEYS) {
        const value = data[key]
        if (inRange(key, value)) {
            limits[key] = value
        }
    }
    return limits
}

async function readState(): Promise<{ writable: boolean, limits: McpLimits }> {
    if (unwritableMemory !== null) {
        return { writable: false, limits: unwritableMemory }
    }
    try {
        const store = await getAppStore()
        const { bytes } = await store.read(MCP_LIMITS_KEY)
        if (bytes === null) {
            return { writable: true, limits: { ...MCP_LIMIT_DEFAULTS } }
        }
        const limits = decode(bytes)
        if (limits !== null) {
            return { writable: true, limits }
        }
    } catch (error) {
        console.error('MCP: Failed to read the server limits:', error)
    }
    unwritableMemory = { ...MCP_LIMIT_DEFAULTS }
    return { writable: false, limits: unwritableMemory }
}

/** The limits in force, read from the store on every call. Never throws; a file that cannot be read gives the defaults. */
export async function readMcpLimits(): Promise<McpLimits> {
    return { ...(await readState()).limits }
}

export type SetMcpLimitResult = { ok: true, persisted: boolean } | { ok: false }

/** Stores one limit. A value that is not a whole number inside its range is refused and changes nothing. */
export async function setMcpLimit(key: McpLimitKey, value: number): Promise<SetMcpLimitResult> {
    if (!inRange(key, value)) {
        return { ok: false }
    }
    let persisted = false
    writeChain = writeChain.then(async () => {
        // Read inside the chain, so two changes made back to back both survive.
        const { writable, limits } = await readState()
        const next: McpLimits = { ...limits, [key]: value }
        if (!writable) {
            unwritableMemory = next
            return
        }
        try {
            const store = await getAppStore()
            await store.write(MCP_LIMITS_KEY, new TextEncoder().encode(JSON.stringify({ v: FORMAT_VERSION, ...next })), 'unconditional')
            persisted = true
        } catch (error) {
            console.error('MCP: Failed to save the server limits:', error)
        }
    })
    await writeChain
    return { ok: true, persisted }
}

/** The result bytes one tool call may put in front of the model. */
export async function mcpResultBytes(): Promise<number> {
    return (await readMcpLimits()).resultKiB * 1024
}

/** The programs that have started once since the app opened, by the caller's own key. */
const startedPrograms = new Set<string>()

export function noteProgramStarted(key: string): void {
    startedPrograms.add(key)
}

/** How long the program `key` may take to start: the user's value, and at least two minutes until it has started once. */
export function programStartMs(key: string, limits: McpLimits): number {
    return (startedPrograms.has(key) ? limits.startSeconds : Math.max(limits.startSeconds, FIRST_START_SECONDS)) * 1000
}

export function resetMcpLimitsForTests(): void {
    unwritableMemory = null
    writeChain = Promise.resolve()
    startedPrograms.clear()
}
